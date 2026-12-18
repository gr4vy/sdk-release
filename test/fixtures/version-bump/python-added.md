# SDK update
## Versioning

Version Bump Type: [patch] - 🤖 (automated)

> [!TIP]
> If updates to your OpenAPI document introduce breaking changes, be sure to update the `info.version` field to [trigger the correct version bump](https://www.speakeasy.com/docs/sdks/manage/versioning#openapi-document-changes).
> Speakeasy supports manual control of SDK versioning through [multiple methods](https://www.speakeasy.com/docs/sdks/manage/versioning#manual-version-bumps).
## Python SDK Changes:
* `gr4vy.transactions.create()`: 
  *  `request.connection_options.stripe_bancontact` **Added**
* `gr4vy.transactions.update()`: 
  *  `request.connection_options.stripe_bancontact` **Added**
* `gr4vy.payment_links.create()`: 
  *  `request.connection_options.stripe_bancontact` **Added**


[View full SDK changelog](https://app.speakeasy.com/org/gr4vy/gr4vy/changes-report/e06ec8a26518c3cab0a4dba786804e06)
<details>
<summary>OpenAPI Change Summary</summary>


```
└─┬Components
  └─┬TransactionConnectionOptions
    └──[+] properties (67817:11)
```

| Document Element | Total Changes | Breaking Changes |
|------------------|---------------|------------------|
| components       | 1             | 0                |



[View full report](https://app.speakeasy.com/org/gr4vy/gr4vy/changes-report/1f3c1a8290e348d522320f4c97888de0)
</details>

<details>
<summary>Linting Report</summary>
0 errors, 2 warnings, 10 hints

[View full report](https://app.speakeasy.com/org/gr4vy/gr4vy/linting-report/b7156264dcd83b73ac954d71d8a3aeec)
</details>

## PYTHON CHANGELOG
No relevant generator changes

<!-- execution_id: b8ce4b23-d56c-5a92-a129-6b97079443ab -->

Based on [Speakeasy CLI](https://github.com/speakeasy-api/speakeasy) 1.814.4

Last updated by [Speakeasy workflow](https://github.com/gr4vy/gr4vy-python/actions/runs/49814103302)
