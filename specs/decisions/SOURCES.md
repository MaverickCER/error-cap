# Sources

Read 2026-12-14.

## Products

| Id  | Project                                          | Page                                                                                                                                                                                                                                |
| --- | ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1  | serialize-error                                  | https://github.com/sindresorhus/serialize-error                                                                                                                                                                                     |
| P2  | error-serializer                                 | https://github.com/ehmicky/error-serializer                                                                                                                                                                                         |
| P3  | Sentry                                           | https://docs.sentry.io/concepts/data-management/event-grouping/ , https://docs.sentry.io/platforms/javascript/configuration/integrations/linkederrors/ , https://docs.sentry.io/security-legal-pii/scrubbing/server-side-scrubbing/ |
| P4  | @hapi/boom, http-errors                          | https://hapi.dev/module/boom/ , https://github.com/jshttp/http-errors                                                                                                                                                               |
| P5  | neverthrow, Effect                               | https://github.com/supermacro/neverthrow , https://effect.website/docs/error-management/expected-errors/                                                                                                                            |
| P6  | verror                                           | https://github.com/TritonDataCenter/node-verror                                                                                                                                                                                     |
| P7  | Pino, LogTape                                    | https://github.com/pinojs/pino/blob/main/docs/redaction.md , https://logtape.org/manual/redaction                                                                                                                                   |
| P8  | gitleaks (MIT, security fixes only from here on) | https://github.com/gitleaks/gitleaks                                                                                                                                                                                                |

## Standards and rules

| Id         | Source                                    | Page                                                                                                                                                  |
| ---------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1 to R3   | RFC 9457, July 2023                       | https://www.rfc-editor.org/rfc/rfc9457.html                                                                                                           |
| R4         | OWASP Error Handling Cheat Sheet          | https://cheatsheetseries.owasp.org/cheatsheets/Error_Handling_Cheat_Sheet.html                                                                        |
| R5         | OWASP Logging Cheat Sheet                 | https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html                                                                               |
| R6         | OWASP Top 10:2025 A10                     | https://top10.owasp.org/2025/A10_2025-Mishandling_of_Exceptional_Conditions                                                                           |
| R7         | OWASP API4:2023                           | https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption                                                                |
| R8         | OWASP API8:2023                           | https://api-security.owasp.org/editions/2023/en/0xa8-security-misconfiguration/                                                                       |
| R9, R10    | CWE-209, CWE-532                          | https://cwe.mitre.org/data/definitions/209.html , https://cwe.mitre.org/data/definitions/532.html                                                     |
| R11        | NIST SP 800-53 Rev 5.2.0 SI-11 (OSCAL)    | https://github.com/usnistgov/oscal-content/blob/main/nist.gov/SP800-53/rev5/json/NIST_SP-800-53_rev5_catalog.json                                     |
| R12 to R15 | Regulation (EU) 2016/679                  | https://eur-lex.europa.eu/eli/reg/2016/679/oj . The 5(1)(c) wording was checked on https://gdpr-info.eu/art-5-gdpr/ , which is not the official text. |
| R16, R17   | PCI SSC FAQs (the standard was not read)  | https://www.pcisecuritystandards.org/faqs/1154/ , https://www.pcisecuritystandards.org/faqs/1492/                                                     |
| R18, R19   | WCAG 2.2, 12 December 2024                | https://www.w3.org/TR/WCAG22/                                                                                                                         |
| R20        | OpenTelemetry semantic conventions 1.45.0 | https://opentelemetry.io/docs/specs/semconv/exceptions/exceptions-logs/                                                                               |
