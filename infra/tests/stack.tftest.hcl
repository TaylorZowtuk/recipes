# The Free plan and capacity rules (hosting and stacks ADRs), checked offline against mock
# providers: provisioned DynamoDB at the stacks' capacities, managed CloudFront policies only, at
# most five behaviours, a cached /api/v/* ahead of /api/* with no origin request policy, no
# distribution-wide error responses, noindex.js on every behaviour, spa.js on the default one
# only, and the bootstrap-made OAC on every origin. Also the spend guard:
# the API's reserved concurrency, the WAF rate limit, the kill switch's wiring in each stack, and
# bootstrap's subscription of each stack's kill switch to the account's spend alarm topic. And the
# backups: the backup bucket's lifecycle rules, the snapshot function's grants, its nightly
# schedule, its stale backup alarm, and the API's read of the backup bucket.

mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = { account_id = "123456789012" }
  }
  mock_data "aws_region" {
    defaults = { region = "us-west-2" }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{}" }
  }
  mock_resource "aws_cloudfront_function" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:function/mock" }
  }
  mock_resource "aws_cloudfront_distribution" {
    defaults = { arn = "arn:aws:cloudfront::123456789012:distribution/MOCK" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::mock" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/mock" }
  }
  mock_resource "aws_cloudwatch_log_group" {
    defaults = { arn = "arn:aws:logs:us-west-2:123456789012:log-group:mock" }
  }
  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:us-west-2:123456789012:function:mock" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:us-west-2:123456789012:mock" }
  }
  mock_resource "aws_cloudwatch_event_rule" {
    defaults = { arn = "arn:aws:events:us-west-2:123456789012:rule/mock" }
  }
  mock_resource "aws_lambda_function_url" {
    defaults = { function_url = "https://abc.lambda-url.us-west-2.on.aws/" }
  }
}

mock_provider "aws" {
  alias = "us_east_1"
  mock_resource "aws_wafv2_web_acl" {
    defaults = { arn = "arn:aws:wafv2:us-east-1:123456789012:global/webacl/mock/1" }
  }
}

run "site" {
  command = apply # against the mock providers: nothing reaches AWS

  module {
    source = "../modules/site"
  }

  variables {
    prefix                             = "plateful-test"
    pwa_bucket                         = "plateful-test-pwa"
    images_bucket                      = "plateful-test-images"
    images_bucket_arn                  = "arn:aws:s3:::plateful-test-images"
    images_bucket_regional_domain_name = "plateful-test-images.s3.us-west-2.amazonaws.com"
    function_name                      = "plateful-test-api"
    function_url_domain                = "abc.lambda-url.us-west-2.on.aws"
    origin_access_control_ids          = { api = "OACAPI", pwa = "OACPWA", images = "OACIMAGES" }
  }

  # Distinct ARNs, so the function-association asserts can tell spa.js from noindex.js.
  override_resource {
    target = aws_cloudfront_function.spa
    values = { arn = "arn:aws:cloudfront::123456789012:function/plateful-test-spa" }
  }
  override_resource {
    target = aws_cloudfront_function.noindex
    values = { arn = "arn:aws:cloudfront::123456789012:function/plateful-test-noindex" }
  }

  assert {
    condition     = length(aws_cloudfront_distribution.this.custom_error_response) == 0
    error_message = "No distribution-wide custom_error_response: /api and /images errors must pass through."
  }
  assert {
    condition     = length(aws_cloudfront_distribution.this.ordered_cache_behavior) + 1 <= 5
    error_message = "The Free plan allows at most five cache behaviours."
  }
  assert {
    condition = try(
      index(aws_cloudfront_distribution.this.ordered_cache_behavior[*].path_pattern, "/api/v/*") <
      index(aws_cloudfront_distribution.this.ordered_cache_behavior[*].path_pattern, "/api/*"),
    false)
    error_message = "A /api/v/* behaviour comes before /api/*, so versioned reads are cached."
  }
  # The managed policies' fixed IDs, as modules/site sets them: CachingOptimized, CachingDisabled,
  # AllViewerExceptHostHeader and SecurityHeadersPolicy.
  assert {
    condition = length([for b in aws_cloudfront_distribution.this.ordered_cache_behavior : b if
      b.path_pattern == "/api/v/*" && b.target_origin_id == "api" &&
      toset(b.allowed_methods) == toset(["GET", "HEAD"]) && toset(b.cached_methods) == toset(["GET", "HEAD"]) &&
      b.cache_policy_id == "658327ea-f89d-4fab-a63d-7e88639e58f6" &&
      b.response_headers_policy_id == "67f7725c-6f97-4210-82d7-5512b31e9d03" &&
      anytrue([for f in b.function_association : f.event_type == "viewer-response" && f.function_arn == "arn:aws:cloudfront::123456789012:function/plateful-test-noindex"])
    ]) == 1
    error_message = "/api/v/* reads the API with GET and HEAD only, on Managed-CachingOptimized, the security headers policy and noindex.js."
  }
  assert {
    condition = alltrue([for b in aws_cloudfront_distribution.this.ordered_cache_behavior :
    b.origin_request_policy_id == null || b.origin_request_policy_id == "" if b.path_pattern == "/api/v/*"])
    error_message = "/api/v/* has no origin request policy: no cookie or viewer Host may reach the API."
  }
  assert {
    condition = length([for b in aws_cloudfront_distribution.this.ordered_cache_behavior : b if
      b.path_pattern == "/api/*" && b.cache_policy_id == "4135ea2d-6df8-44a3-9df3-4b5a84be39ad" &&
    b.origin_request_policy_id == "b689b0a8-53d0-40ab-baf2-68738e2966ac"]) == 1
    error_message = "/api/* is uncached (Managed-CachingDisabled) and forwards the viewer's cookies (AllViewerExceptHostHeader)."
  }
  assert {
    condition = alltrue([for b in concat(aws_cloudfront_distribution.this.ordered_cache_behavior, aws_cloudfront_distribution.this.default_cache_behavior) :
      contains(["658327ea-f89d-4fab-a63d-7e88639e58f6", "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"], b.cache_policy_id) &&
      contains(["", "b689b0a8-53d0-40ab-baf2-68738e2966ac"], b.origin_request_policy_id == null ? "" : b.origin_request_policy_id) &&
      b.response_headers_policy_id == "67f7725c-6f97-4210-82d7-5512b31e9d03"
    ])
    error_message = "Every behaviour uses only the managed policies: the Free plan forbids custom ones."
  }
  # Keeps the policy asserts above from passing on nulls: the behaviours use two distinct cache policies.
  assert {
    condition = length(toset([for b in concat(aws_cloudfront_distribution.this.ordered_cache_behavior, aws_cloudfront_distribution.this.default_cache_behavior) :
    b.cache_policy_id if b.cache_policy_id != null])) == 2
    error_message = "The behaviours' cache policy IDs are set and differ, so the policy asserts compare real values."
  }
  assert {
    condition = alltrue([for b in concat(aws_cloudfront_distribution.this.ordered_cache_behavior, aws_cloudfront_distribution.this.default_cache_behavior) :
    anytrue([for f in b.function_association : f.event_type == "viewer-response" && f.function_arn == "arn:aws:cloudfront::123456789012:function/plateful-test-noindex"])])
    error_message = "Every behaviour runs noindex.js on viewer responses."
  }
  assert {
    condition = alltrue([for b in aws_cloudfront_distribution.this.ordered_cache_behavior :
    alltrue([for f in b.function_association : f.event_type != "viewer-request"])])
    error_message = "spa.js runs on the default behaviour only."
  }
  assert {
    condition = anytrue([for f in aws_cloudfront_distribution.this.default_cache_behavior[0].function_association :
    f.event_type == "viewer-request" && f.function_arn == "arn:aws:cloudfront::123456789012:function/plateful-test-spa"])
    error_message = "The default behaviour runs spa.js on viewer requests."
  }
  assert {
    condition = (
      { for o in aws_cloudfront_distribution.this.origin : o.origin_id => o.origin_access_control_id } ==
      { api = "OACAPI", pwa = "OACPWA", images = "OACIMAGES" }
    )
    error_message = "Each origin is locked with its own bootstrap-made OAC."
  }
  assert {
    condition = (
      length(aws_wafv2_web_acl.this.rule) == 1 &&
      one(aws_wafv2_web_acl.this.rule[*].statement[0].rate_based_statement[0].limit) == 1000 &&
      one(aws_wafv2_web_acl.this.rule[*].statement[0].rate_based_statement[0].evaluation_window_sec) == 300 &&
      one(aws_wafv2_web_acl.this.rule[*].statement[0].rate_based_statement[0].aggregate_key_type) == "IP" &&
      length(one(aws_wafv2_web_acl.this.rule[*].action[0].block)) == 1
    )
    error_message = "One WAF rule blocks an IP over 1,000 requests per 5 minutes, above the phones' 3 s sync poll."
  }
  assert {
    condition     = length(aws_wafv2_web_acl.this.rule) <= 5
    error_message = "The Free plan allows at most five WAF rules."
  }
}

run "api" {
  command = apply

  module {
    source = "../modules/api"
  }

  variables {
    function_name            = "plateful-test-api"
    zip_path                 = "main.tf"
    runtime                  = "python3.14"
    lwa_layer_arn            = "arn:aws:lambda:us-west-2:753240598075:layer:LambdaAdapterLayerArm64:30"
    environment              = {}
    data_policy_json         = "{}"
    permissions_boundary_arn = "arn:aws:iam::123456789012:policy/plateful-test-boundary"
    reserved_concurrency     = 3
  }

  assert {
    condition     = aws_lambda_function.this.reserved_concurrent_executions == 3
    error_message = "The API reserves, and is capped at, the given concurrency."
  }
}

run "kill_switch" {
  command = apply

  module {
    source = "../modules/kill-switch"
  }

  variables {
    name                     = "plateful-test-kill-switch"
    zip_path                 = "main.tf"
    runtime                  = "python3.14"
    api_function_name        = "plateful-test-api"
    api_function_arn         = "arn:aws:lambda:us-west-2:123456789012:function:plateful-test-api"
    account_topic_arn        = "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm"
    permissions_boundary_arn = "arn:aws:iam::123456789012:policy/plateful-test-boundary"
  }

  override_resource {
    target = aws_lambda_function.this
    values = { arn = "arn:aws:lambda:us-west-2:123456789012:function:plateful-test-kill-switch" }
  }
  override_resource {
    target = aws_sns_topic.stack
    values = { arn = "arn:aws:sns:us-west-2:123456789012:plateful-test-kill-switch" }
  }

  assert {
    condition = (
      aws_lambda_function.this.handler == "recipes.kill_switch.handler" &&
      aws_lambda_function.this.layers == null &&
      aws_lambda_function.this.environment[0].variables["API_FUNCTION_NAME"] == "plateful-test-api"
    )
    error_message = "The kill switch runs the plain Python handler from the API's zip, aimed at the API."
  }
  assert {
    condition     = output.wiring.api_function_arns == ["arn:aws:lambda:us-west-2:123456789012:function:plateful-test-api"]
    error_message = "The kill switch may set the concurrency of the API's function only."
  }
  assert {
    condition     = aws_iam_role.this.permissions_boundary == "arn:aws:iam::123456789012:policy/plateful-test-boundary"
    error_message = "The kill switch's role carries the stack's permissions boundary."
  }
  assert {
    condition = (
      aws_sns_topic_subscription.stack.topic_arn == "arn:aws:sns:us-west-2:123456789012:plateful-test-kill-switch" &&
      aws_sns_topic_subscription.stack.protocol == "lambda" &&
      aws_sns_topic_subscription.stack.endpoint == "arn:aws:lambda:us-west-2:123456789012:function:plateful-test-kill-switch"
    )
    error_message = "The kill switch is subscribed to the stack's topic; infra/bootstrap subscribes it to the account's."
  }
  assert {
    condition = (
      toset([for p in aws_lambda_permission.sns : p.source_arn]) == toset([
        "arn:aws:sns:us-west-2:123456789012:plateful-test-kill-switch",
        "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm",
      ]) &&
      alltrue([for p in aws_lambda_permission.sns :
      p.principal == "sns.amazonaws.com" && p.action == "lambda:InvokeFunction" && p.function_name == "plateful-test-kill-switch"])
    )
    error_message = "Each topic, and only those, may invoke the kill switch."
  }
}

run "backup" {
  command = apply

  module {
    source = "../modules/backup"
  }

  variables {
    name                     = "plateful-test-backup"
    bucket                   = "plateful-test-backup-123456789012"
    zip_path                 = "main.tf"
    runtime                  = "python3.14"
    table_name               = "plateful-test"
    table_arn                = "arn:aws:dynamodb:us-west-2:123456789012:table/plateful-test"
    images_bucket            = "plateful-test-images"
    images_bucket_arn        = "arn:aws:s3:::plateful-test-images"
    read_units               = 2.5
    permissions_boundary_arn = "arn:aws:iam::123456789012:policy/plateful-test-boundary"
  }

  override_resource {
    target = module.bucket.aws_s3_bucket.this
    values = { id = "plateful-test-backup-123456789012", arn = "arn:aws:s3:::plateful-test-backup-123456789012" }
  }
  override_resource {
    target = aws_lambda_function.this
    values = { arn = "arn:aws:lambda:us-west-2:123456789012:function:plateful-test-backup" }
  }
  override_resource {
    target = aws_cloudwatch_event_rule.nightly
    values = { arn = "arn:aws:events:us-west-2:123456789012:rule/plateful-test-backup" }
  }
  override_resource {
    target = aws_cloudwatch_log_group.this
    values = { arn = "arn:aws:logs:us-west-2:123456789012:log-group:/aws/lambda/plateful-test-backup" }
  }
  override_resource {
    target = aws_sns_topic.alarm
    values = { arn = "arn:aws:sns:us-west-2:123456789012:plateful-test-backup" }
  }

  assert {
    condition = (
      { for r in aws_s3_bucket_lifecycle_configuration.this.rule : r.filter[0].prefix => r.expiration[0].days
        if length(r.expiration) > 0 } == {
        "snapshots/nightly/"     = 30
        "snapshots/pre-release/" = 30
        "snapshots/monthly/"     = 365
      } &&
      alltrue([for r in aws_s3_bucket_lifecycle_configuration.this.rule : r.status == "Enabled"])
    )
    error_message = "Nightly and pre-release snapshots expire after 30 days, monthly ones after 365."
  }
  assert {
    condition = alltrue([for r in aws_s3_bucket_lifecycle_configuration.this.rule :
      length(r.expiration) == 0 || startswith(coalesce(r.filter[0].prefix, ""), "snapshots/")
    ])
    error_message = "Only snapshots expire: no rule expires images/ or the whole bucket."
  }
  assert {
    condition = anytrue([for r in aws_s3_bucket_lifecycle_configuration.this.rule :
    length(r.abort_incomplete_multipart_upload) == 1 && r.abort_incomplete_multipart_upload[0].days_after_initiation == 1])
    error_message = "Incomplete multipart uploads are aborted after a day."
  }
  assert {
    condition = (
      aws_lambda_function.this.handler == "recipes.backup.handler" &&
      aws_lambda_function.this.layers == null &&
      aws_lambda_function.this.timeout == 900 && aws_lambda_function.this.memory_size == 512 &&
      one(aws_lambda_function.this.architectures) == "arm64"
    )
    error_message = "The snapshot runs the plain Python handler from the API's zip, on arm64, for up to 15 minutes at 512 MB."
  }
  assert {
    condition = output.wiring.environment == tomap({
      TABLE_NAME          = "plateful-test"
      IMAGES_BUCKET       = "plateful-test-images"
      BACKUP_BUCKET       = "plateful-test-backup-123456789012"
      SNAPSHOT_READ_UNITS = "2.5"
    })
    error_message = "The snapshot gets the table, both buckets and its read pace."
  }
  assert {
    condition     = aws_iam_role.this.permissions_boundary == "arn:aws:iam::123456789012:policy/plateful-test-boundary"
    error_message = "The snapshot's role carries the stack's permissions boundary."
  }
  assert {
    condition = output.wiring.grants == {
      Table = {
        actions   = toset(["dynamodb:GetItem", "dynamodb:Scan"])
        resources = toset(["arn:aws:dynamodb:us-west-2:123456789012:table/plateful-test"])
      }
      ImagesList = {
        actions   = toset(["s3:ListBucket"])
        resources = toset(["arn:aws:s3:::plateful-test-images"])
      }
      ImagesRead = {
        actions   = toset(["s3:GetObject"])
        resources = toset(["arn:aws:s3:::plateful-test-images/*"])
      }
      BackupList = {
        actions   = toset(["s3:ListBucket"])
        resources = toset(["arn:aws:s3:::plateful-test-backup-123456789012"])
      }
      BackupObjects = {
        actions   = toset(["s3:GetObject", "s3:PutObject"])
        resources = toset(["arn:aws:s3:::plateful-test-backup-123456789012/*"])
      }
      Logs = {
        actions   = toset(["logs:CreateLogStream", "logs:PutLogEvents"])
        resources = toset(["arn:aws:logs:us-west-2:123456789012:log-group:/aws/lambda/plateful-test-backup:*"])
      }
    }
    error_message = "The snapshot may only scan the table, read the images, read and write the backup bucket, and log: no deletes, no other writes."
  }
  assert {
    condition = (
      aws_cloudwatch_event_rule.nightly.name == "plateful-test-backup" &&
      aws_cloudwatch_event_rule.nightly.schedule_expression == "cron(0 10 * * ? *)" &&
      aws_cloudwatch_event_target.nightly.rule == "plateful-test-backup" &&
      aws_cloudwatch_event_target.nightly.arn == "arn:aws:lambda:us-west-2:123456789012:function:plateful-test-backup" &&
      jsondecode(aws_cloudwatch_event_target.nightly.input) == { kind = "nightly" }
    )
    error_message = "An EventBridge rule runs the snapshot at 10:00 UTC each day with {\"kind\": \"nightly\"}."
  }
  assert {
    condition = (
      aws_lambda_permission.nightly.principal == "events.amazonaws.com" &&
      aws_lambda_permission.nightly.action == "lambda:InvokeFunction" &&
      aws_lambda_permission.nightly.function_name == "plateful-test-backup" &&
      aws_lambda_permission.nightly.source_arn == "arn:aws:events:us-west-2:123456789012:rule/plateful-test-backup"
    )
    error_message = "Only the nightly rule may invoke the snapshot through EventBridge."
  }
  assert {
    condition = (
      aws_lambda_function_event_invoke_config.this.function_name == "plateful-test-backup" &&
      aws_lambda_function_event_invoke_config.this.maximum_retry_attempts == 0
    )
    error_message = "An asynchronous snapshot (nightly or pre-release) is never retried: a failure is one paced Scan, not three."
  }
  assert {
    condition = (
      aws_cloudwatch_metric_alarm.stale.alarm_name == "plateful-test-backup" &&
      aws_cloudwatch_metric_alarm.stale.namespace == "Plateful" &&
      aws_cloudwatch_metric_alarm.stale.metric_name == "NightlyBackupSnapshots" &&
      aws_cloudwatch_metric_alarm.stale.dimensions == tomap({ FunctionName = "plateful-test-backup" }) &&
      aws_cloudwatch_metric_alarm.stale.statistic == "Sum" &&
      aws_cloudwatch_metric_alarm.stale.period == 86400 &&
      aws_cloudwatch_metric_alarm.stale.evaluation_periods == 1 &&
      aws_cloudwatch_metric_alarm.stale.threshold == 1 &&
      aws_cloudwatch_metric_alarm.stale.comparison_operator == "LessThanThreshold" &&
      aws_cloudwatch_metric_alarm.stale.treat_missing_data == "breaching"
    )
    error_message = "The stale backup alarm fires when a day's count of completed nightly snapshots (recipes.backup's metric, by function) is under 1, or missing."
  }
  assert {
    condition = (
      length(one(aws_cloudwatch_metric_alarm.stale.evaluation_window).wall_clock_window) == 1 &&
      one(aws_cloudwatch_metric_alarm.stale.evaluation_window[0].wall_clock_window).timezone == null
    )
    error_message = "The alarm evaluates the last whole UTC day, not a sliding window, which would borrow older datapoints to fill a missing day."
  }
  assert {
    condition = (
      one(aws_cloudwatch_metric_alarm.stale.warm_up_configuration).warm_up_period_duration_in_minutes == 2880 &&
      one(aws_cloudwatch_metric_alarm.stale.warm_up_configuration).only_start_evaluating_after_warm_up_period_ends
    )
    error_message = "A new alarm waits two days, until a whole UTC day with a nightly in it has passed, before it evaluates."
  }
  assert {
    condition = (
      aws_sns_topic.alarm.name == "plateful-test-backup" &&
      aws_cloudwatch_metric_alarm.stale.alarm_actions == toset(["arn:aws:sns:us-west-2:123456789012:plateful-test-backup"]) &&
      aws_cloudwatch_metric_alarm.stale.ok_actions == toset(["arn:aws:sns:us-west-2:123456789012:plateful-test-backup"]) &&
      length(coalesce(aws_cloudwatch_metric_alarm.stale.insufficient_data_actions, [])) == 0
    )
    error_message = "The alarm and its recovery go to the stack's own backup alarm topic, never the spend alarm's, which trips the kill switches."
  }
}

run "store" {
  command = apply

  module {
    source = "../modules/store"
  }

  variables {
    table_name          = "plateful-test"
    images_bucket       = "plateful-test-images"
    ssm_prefix          = "/plateful/test/"
    read_capacity       = 3
    write_capacity      = 4
    deletion_protection = false
  }

  assert {
    condition = (
      aws_dynamodb_table.this.billing_mode == "PROVISIONED" &&
      aws_dynamodb_table.this.read_capacity == 3 && aws_dynamodb_table.this.write_capacity == 4
    )
    error_message = "The table is provisioned at the given capacities, so excess traffic throttles instead of billing."
  }
  assert {
    condition = toset(keys(aws_ssm_parameter.secret)) == toset([
      "editor-allowlist", "session-hmac-key", "service-token-hash", "google-client-id",
      "groq-api-key",
    ])
    error_message = "The store holds the five parameters the API reads."
  }
  assert {
    condition = alltrue([
      for k, p in aws_ssm_parameter.secret :
      p.name == "/plateful/test/${k}" && p.type == "SecureString" && p.value_wo_version == 1
    ])
    error_message = "Each parameter sits under the stack's prefix, written once as a placeholder (version 1) that Terraform never reverts."
  }
}

run "prod" {
  command = plan

  module {
    source = "../stacks/prod"
  }

  variables {
    lambda_zip = "main.tf" # any file: the zip's hash is all Terraform reads
  }

  override_data {
    target = module.stack.data.terraform_remote_state.bootstrap
    values = { outputs = {
      origin_access_control_ids = { prod = { api = "A", pwa = "P", images = "I" } }
      spend_alarm_topic_arn     = "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm"
    } }
  }
  override_resource {
    target          = module.stack.module.api.aws_lambda_function.this
    values          = { arn = "arn:aws:lambda:us-west-2:123456789012:function:plateful-prod-api" }
    override_during = plan
  }

  assert {
    condition     = module.stack.table_capacity == { read = 10, write = 10 }
    error_message = "Prod's table is provisioned at 10 RCU and 10 WCU."
  }
  assert {
    condition = (
      module.stack.api_reserved_concurrency == 3 &&
      module.stack.api_applied_reserved_concurrency == 3
    )
    error_message = "The API reserves 3 concurrent executions by default (hosting ADR)."
  }
  assert {
    condition = (
      module.stack.kill_switch.api_function_name == "plateful-prod-api" &&
      module.stack.kill_switch.function_name == "plateful-prod-kill-switch" && # the name bootstrap subscribes
      module.stack.kill_switch.api_function_arns == ["arn:aws:lambda:us-west-2:123456789012:function:plateful-prod-api"]
    )
    error_message = "Prod's kill switch, plateful-prod-kill-switch, throttles prod's API, and may set only its concurrency."
  }
  assert {
    condition     = module.stack.kill_switch.topic_arns["account"] == "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm"
    error_message = "The account's spend alarm topic, from bootstrap's state, may invoke prod's kill switch."
  }
  assert {
    condition = (
      module.stack.backup_function_name == "plateful-prod-backup" &&
      module.stack.backup.environment["TABLE_NAME"] == "plateful-prod" &&
      module.stack.backup.environment["BACKUP_BUCKET"] == "plateful-prod-backup-123456789012" &&
      module.stack.backup.environment["SNAPSHOT_READ_UNITS"] == "5"
    )
    error_message = "Prod's snapshot, plateful-prod-backup, scans prod's table at half its 10 RCU into plateful-prod-backup-<account>."
  }
  assert {
    condition     = module.stack.api_environment["BACKUP_BUCKET"] == "plateful-prod-backup-123456789012"
    error_message = "The API knows prod's backup bucket, to presign backup pull's links."
  }
}

run "staging" {
  command = plan

  module {
    source = "../stacks/staging"
  }

  variables {
    lambda_zip = "main.tf"
  }

  override_data {
    target = module.stack.data.terraform_remote_state.bootstrap
    values = { outputs = {
      origin_access_control_ids = { staging = { api = "A", pwa = "P", images = "I" } }
      spend_alarm_topic_arn     = "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm"
    } }
  }

  assert {
    condition     = module.stack.table_capacity == { read = 5, write = 5 }
    error_message = "Staging's table is provisioned at 5 RCU and 5 WCU, so both stacks stay within the free 25."
  }
  assert {
    condition     = module.stack.kill_switch.api_function_name == "plateful-staging-api"
    error_message = "Staging's kill switch throttles staging's API."
  }
  assert {
    condition = (
      module.stack.backup_function_name == "plateful-staging-backup" &&
      module.stack.backup.environment["BACKUP_BUCKET"] == "plateful-staging-backup-123456789012" &&
      module.stack.backup.environment["SNAPSHOT_READ_UNITS"] == "5"
    )
    error_message = "Staging has its own snapshot and backup bucket, paced at all of its 5 RCU, so a prod-sized Scan fits in 15 minutes."
  }
  assert {
    condition     = module.stack.api_environment["BACKUP_BUCKET"] == "plateful-staging-backup-123456789012"
    error_message = "The API knows staging's backup bucket."
  }
  assert {
    condition     = output.restore_bucket == "plateful-prod-backup-123456789012"
    error_message = "Staging is restored from prod's backup bucket."
  }
}

# A deploy while the kill switch is tripped (scripts/deploy.sh) keeps the API at 0, and still
# reports the configured value for the reset to restore.
run "staging_tripped" {
  command = plan

  module {
    source = "../stacks/staging"
  }

  variables {
    lambda_zip          = "main.tf"
    kill_switch_tripped = true
  }

  override_data {
    target = module.stack.data.terraform_remote_state.bootstrap
    values = { outputs = {
      origin_access_control_ids = { staging = { api = "A", pwa = "P", images = "I" } }
      spend_alarm_topic_arn     = "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm"
    } }
  }

  assert {
    condition     = module.stack.api_applied_reserved_concurrency == 0
    error_message = "kill_switch_tripped = true keeps the API at 0 reserved concurrency."
  }
  assert {
    condition     = module.stack.api_reserved_concurrency == 3
    error_message = "The output stays the configured value while tripped, so the reset has something to restore."
  }
}

run "prod_tripped" {
  command = plan

  module {
    source = "../stacks/prod"
  }

  variables {
    lambda_zip          = "main.tf"
    kill_switch_tripped = true
  }

  override_data {
    target = module.stack.data.terraform_remote_state.bootstrap
    values = { outputs = {
      origin_access_control_ids = { prod = { api = "A", pwa = "P", images = "I" } }
      spend_alarm_topic_arn     = "arn:aws:sns:us-east-1:123456789012:plateful-spend-alarm"
    } }
  }

  assert {
    condition     = module.stack.api_applied_reserved_concurrency == 0 && module.stack.api_reserved_concurrency == 3
    error_message = "Prod passes kill_switch_tripped through: the API stays at 0 and the output stays 3."
  }
}

# Bootstrap subscribes each stack's kill switch to the account's spend alarm topic, at the ARN
# stack-access builds for it (the region is mocked here; the wizard's check_kill_switches confirms
# it on AWS).
run "bootstrap" {
  command = plan

  module {
    source = "../bootstrap"
  }

  assert {
    condition = (
      module.spend_alarm.kill_switch_endpoints == {
        prod    = "arn:aws:lambda:us-west-2:123456789012:function:plateful-prod-kill-switch"
        staging = "arn:aws:lambda:us-west-2:123456789012:function:plateful-staging-kill-switch"
      }
    )
    error_message = "Bootstrap subscribes both stacks' kill-switch functions, at their real ARNs, to the account topic."
  }
}
