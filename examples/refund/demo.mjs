// The "See it run" example in README.md. scripts/check-readme-example-fresh.mjs runs it and compares.
import { defineError, toClientError, toLogProperties, tryCatch } from "@maverickcer/error-cap"

const refund = defineError({
  namespace: "PAY",
  code: "REFUND_FAILED",
  category: "payment",
  level: "fatal",
  groups: ["payments:refunds"],
  publicMessage: "The refund could not be completed.",
  troubleshooting: { text: "Our team has been told.", action: "contact-support" },
  developerFix: "Check the processor dashboard for the payment id.",
})

const [, error] = await tryCatch(
  () => {
    throw Object.assign(new Error("processor said no for jane@example.com"), {
      code: "PAY.REFUND_FAILED",
    })
  },
  { definitions: [refund] },
)

const client = toClientError(error)
const log = toLogProperties(error)
// The stack and origin hold paths from this machine, so they are left out.
const { errorCode, level, groups, fingerprint, errorMessage, fix, nextStep } = log
console.log(JSON.stringify(client, null, 2))
console.log(
  JSON.stringify({ errorCode, level, groups, fingerprint, errorMessage, fix, nextStep }, null, 2),
)
