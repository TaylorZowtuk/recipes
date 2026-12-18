# Plateful

Plateful is an installable, offline-capable web app (a PWA) for one household's recipe collection.
The household browses and cooks recipes, plans the week and shops from one shared Grocery List. Anyone
with the link can read the recipes. Only signed-in [Editors](reference/glossary.md) can change them.
A FastAPI backend and a React frontend run on AWS Always Free, behind CloudFront.

## Start here

| You are | You want to | Read |
| --- | --- | --- |
| A household member (Visitor or Editor) | Learn the app by doing | [Getting started](getting-started/index.md) |
| A household member | Do one task, such as add a recipe or tick the Grocery List | [User guide](guide/roles-and-sign-in.md) |
| Anyone | Understand why the app works as it does | [Concepts](concepts/recipe-lifecycle.md) |
| The operator | Set up AWS, deploy, back up, run enrichment | [Operate](operate/index.md) |
| A developer or a coding agent | Run the app locally and change it | [Develop](develop/index.md) |
| A developer, an agent or the operator | Look up a command, an endpoint or a field | [Reference](reference/make-targets.md) |

## The four places

The app has four tabs. On a phone they are a bar at the bottom. On a desktop they are a rail on the left.

| Tab | What it holds | Who can change it |
| --- | --- | --- |
| **Recipes** | The Collection: Cards, search, Tags, filters, and each recipe with Cooking mode | Editors (Visitors read) |
| **Week** | The Week Plan and its Grocery List | Editors (Visitors see a Demo) |
| **Fridge** | What is in this device's fridge, and the recipes that use it | Anyone, on this device only |
| **Sites** | The household's Favorite Sites, to find new recipes | Editors (Visitors read) |

## System overview

```mermaid
flowchart LR
    phone["Phone or desktop<br/>PWA + service worker"]
    cli["Operator's machine<br/>enrich, fallback,<br/>bulk import, backup pull"]
    cf["CloudFront + WAF"]
    pwa[("S3: PWA bundle")]
    img[("S3: images")]
    api["Lambda: FastAPI"]
    ddb[("DynamoDB table")]
    ssm[("SSM parameters")]
    google["Google Sign-In"]
    backup["Lambda: Backup Snapshot"]
    bak[("S3: backups")]

    phone -->|"/ (app)"| cf
    cli -->|"service token"| cf
    cf --> pwa
    cf -->|"/images/*"| img
    cf -->|"/api/*"| api
    api --> ddb
    api --> ssm
    api --> google
    api --> img
    backup --> ddb
    backup --> bak
    img -.->|"nightly copy"| bak
```

Each part has its own page:

- The AWS resources: [Architecture](operate/architecture.md) and [Infrastructure code](develop/infrastructure-code.md).
- The API: [Backend](develop/backend.md) and the [API reference](reference/api.md).
- The PWA, its cache and its sync: [Frontend](develop/frontend.md) and [Offline and sync](concepts/offline-and-sync.md).
- What is stored: [Data model](reference/data-model.md).
