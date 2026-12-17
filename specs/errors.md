# error-cap: codes and catalog

A code is `NAMESPACE.CODE` and never changes meaning. Each half matches `^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$`; the
namespace is at most 32 characters and the rest at most 64.

## Namespaces

| Namespace                                             | Owner                             |
| ----------------------------------------------------- | --------------------------------- |
| `CORE`, `VALIDATION`, `NETWORK`, `DATABASE`, `STRIPE` | error-cap (its core and adapters) |
| any other                                             | the app                           |

`STRIPE.*` describes a provider's failure. It holds no money logic, so it stays with the adapter.

## error-cap's own catalog

Every entry has English public text, a `messageId` (the lower-cased code), a next step and
`docs` = `https://maverickcer.github.io/error-cap/errors/<CODE>`. Every `CORE.*` entry also has a `developerFix`; an
adapter entry has one where its adapter supplies it. Each also has the `httpStatus` below (our judgement),
which only `httpStatusFrom` applies and which it always includes. `CORE.INVALID_INPUT` is for a call made wrongly; a
client's bad field is `VALIDATION.INVALID_INPUT` or the package's own validation code.

| Code                             | Entry                    | Category           | Retryable | HTTP | Public message                                    |
| -------------------------------- | ------------------------ | ------------------ | --------- | ---- | ------------------------------------------------- |
| `CORE.UNKNOWN`                   | result, root             | unknown            | unknown   | 500  | An unexpected error occurred.                     |
| `CORE.CANCELLED`                 | result, root             | cancellation       | unknown   | 500  | The operation was cancelled.                      |
| `CORE.TIMEOUT`                   | result, root             | timeout            | unknown   | 504  | The operation timed out.                          |
| `CORE.INVALID_INPUT`             | result, root             | runtime            | false     | 400  | The request could not be started.                 |
| `CORE.UNSUPPORTED_RUNTIME`       | result, root             | runtime            | false     | 500  | This device or server cannot do that.             |
| `CORE.INTERNAL_DEFECT`           | result, root             | runtime            | false     | 500  | Something went wrong on our side.                 |
| `CORE.CALLBACK_FAILED`           | result, root             | runtime            | false     | 500  | Something went wrong on our side.                 |
| `CORE.DESERIALIZATION_FAILED`    | root                     | serialization      | false     | 500  | The error could not be read.                      |
| `CORE.UNSUPPORTED_SCHEMA`        | root                     | serialization      | false     | 500  | The error uses an unsupported schema version.     |
| `STRIPE.CARD_DECLINED`           | stripe                   | payment            | false     | 402  | The payment could not be completed.               |
| `STRIPE.INSUFFICIENT_FUNDS`      | stripe                   | payment            | false     | 402  | The payment could not be completed.               |
| `STRIPE.CARD_EXPIRED`            | stripe                   | payment            | false     | 402  | The payment method has expired.                   |
| `STRIPE.CARD_CVC_INVALID`        | stripe                   | payment            | false     | 402  | The payment details are not valid.                |
| `STRIPE.CARD_NUMBER_INVALID`     | stripe                   | payment            | false     | 402  | The payment details are not valid.                |
| `STRIPE.PROCESSING_FAILED`       | stripe                   | payment            | unknown   | 502  | The payment could not be processed.               |
| `STRIPE.CARD_ERROR`              | stripe                   | payment            | unknown   | 402  | The payment could not be completed.               |
| `STRIPE.INVALID_REQUEST`         | stripe                   | validation         | false     | 500  | The payment request was not valid.                |
| `STRIPE.RESOURCE_MISSING`        | stripe                   | not-found          | false     | 500  | The payment resource was not found.               |
| `STRIPE.IDEMPOTENCY_CONFLICT`    | stripe                   | conflict           | false     | 409  | This request conflicts with an earlier one.       |
| `STRIPE.RATE_LIMITED`            | stripe                   | rate-limit         | true      | 503  | Too many requests. Try again later.               |
| `STRIPE.AUTHENTICATION_FAILED`   | stripe                   | authentication     | unknown   | 500  | The payment provider rejected the credentials.    |
| `STRIPE.PERMISSION_DENIED`       | stripe                   | authorization      | unknown   | 500  | The payment provider denied the request.          |
| `STRIPE.CONNECTION_FAILED`       | stripe                   | network            | unknown   | 502  | The payment provider could not be reached.        |
| `STRIPE.API_ERROR`               | stripe                   | unavailable        | unknown   | 502  | The payment provider had a problem.               |
| `DATABASE.CONNECTION_FAILED`     | database                 | database           | unknown   | 503  | The data service is unavailable.                  |
| `DATABASE.UNIQUE_VIOLATION`      | database                 | conflict           | false     | 409  | That value already exists.                        |
| `DATABASE.CONSTRAINT_VIOLATION`  | database                 | integrity          | false     | 409  | The data does not meet a requirement.             |
| `DATABASE.SERIALIZATION_FAILURE` | database                 | conflict           | true      | 409  | The operation conflicted with another. Try again. |
| `DATABASE.DEADLOCK`              | database                 | conflict           | true      | 409  | The operation conflicted with another. Try again. |
| `DATABASE.RESOURCE_EXHAUSTED`    | database                 | resource-exhausted | unknown   | 503  | The data service is out of resources.             |
| `DATABASE.BUSY`                  | database                 | unavailable        | unknown   | 503  | The data service is busy.                         |
| `NETWORK.CONNECTION_REFUSED`     | fetch                    | network            | unknown   | 502  | The service could not be reached.                 |
| `NETWORK.CONNECTION_RESET`       | fetch                    | network            | unknown   | 502  | The connection was interrupted.                   |
| `NETWORK.DNS_FAILED`             | fetch                    | network            | unknown   | 502  | The service address could not be found.           |
| `NETWORK.INVALID_URL`            | fetch                    | network            | unknown   | 500  | The service address is not valid.                 |
| `VALIDATION.INVALID_INPUT`       | standard-schema, valibot | validation         | false     | 400  | Some of the information provided is not valid.    |

The shared message `core.maintainer_only` ("Something went wrong on our side."), is the public text of any
definition with `audience: "maintainer"`.
