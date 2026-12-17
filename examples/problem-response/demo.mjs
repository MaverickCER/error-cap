// An RFC 9457 problem response for a failed payment. The app picks the status; the body holds public data only.
import { normalizeError } from "@maverickcer/error-cap"
import { toHttpResponse, toProblemDetails } from "@maverickcer/error-cap/http"
import { createStripeErrorParser } from "@maverickcer/error-cap/stripe"

const declined = {
  type: "StripeCardError",
  rawType: "card_error",
  code: "card_declined",
  decline_code: "insufficient_funds",
  requestId: "req_demo",
  message: "Your card has insufficient funds. card 4242424242424242",
}
const error = normalizeError(declined, { parsers: [createStripeErrorParser()] })

console.log(JSON.stringify(toProblemDetails(error, { status: 402 }), null, 2))
const response = toHttpResponse(error, { status: 402 })
console.log(response.status, response.headers["content-type"])
console.log(JSON.stringify(response.body).includes("4242"))
