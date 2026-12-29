# The staging stack. Shared resources are in ../../modules/stack; this file holds only staging's values.
# Init with the state bucket from infra/bootstrap:
#   terraform init -backend-config="bucket=plateful-tfstate-<account id>"
terraform {
  required_version = "~> 1.16" # the toolchain image pins the exact version (docker/Dockerfile)

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.69"
    }
  }

  backend "s3" {
    key          = "staging/terraform.tfstate"
    region       = "us-west-2"
    encrypt      = true
    use_lockfile = true
  }
}

locals {
  stack = "staging"
  tags = {
    Project = "plateful"
    Stack   = local.stack # the deploy role scopes CloudFront by this tag
  }
}

provider "aws" {
  region = "us-west-2"
  default_tags {
    tags = local.tags
  }
}

# CloudFront-scoped WAF web ACLs live in us-east-1.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags {
    tags = local.tags
  }
}

variable "lambda_zip" {
  description = "The API's Lambda zip, built by `make lambda`."
  type        = string
  default     = "../../../backend/dist/lambda.zip"
}

variable "api_reserved_concurrency" {
  description = "The API's reserved concurrency, which the kill switch's reset restores."
  type        = number
  default     = 3
}

variable "kill_switch_tripped" {
  description = "`make deploy` sets this while the kill switch is tripped, so the apply keeps the API at 0."
  type        = bool
  default     = false
}

module "stack" {
  source = "../../modules/stack"
  providers = {
    aws           = aws
    aws.us_east_1 = aws.us_east_1
  }
  stack          = local.stack
  read_capacity  = 5
  write_capacity = 5
  # All of it: at half, a prod-sized Scan would outrun the function's 15 minutes, and nothing else
  # reads staging at the nightly's 10:00 UTC (the table's burst capacity covers the odd e2e run).
  snapshot_read_units = 5
  deletion_protection = false
  lambda_zip          = var.lambda_zip

  api_reserved_concurrency = var.api_reserved_concurrency
  kill_switch_tripped      = var.kill_switch_tripped
}

data "aws_caller_identity" "current" {}

# Prod's names, for the restore_bucket output: staging's deploy role can't read prod's state.
module "restore_source" {
  source     = "../../modules/stack-access"
  stack      = "prod"
  account_id = data.aws_caller_identity.current.account_id
  region     = "us-west-2"
}

# Staging only: the user behind `make dev STAGING_PROFILE=...`. Its access key is made by hand.
module "dev_user" {
  source                   = "../../modules/dev-user"
  name                     = "${module.stack.access.prefix}-dev"
  data_policy_json         = module.stack.access.data_policy_json
  permissions_boundary_arn = module.stack.access.boundary_arn
}
