import { describe, expect, it } from "vitest"
import { ignore, load } from "./redaction-exact-load.js"

/** Whether the baseline hides the value under `key`, with the module evaluated inside the test. */
async function hider(): Promise<(key: string) => boolean> {
  const m = await load()
  const policy = m.createRedactionPolicy()
  return (key) => m.shouldRedactValue(policy, [key], "v", ignore)
}

/**
 * A name written in pieces is read as one word. Every piece and every shorter run of pieces is checked to be
 * readable, so only the whole name can be what hides it.
 */
async function hiddenOnlyAsAWhole(prefix: string, pieces: readonly string[]): Promise<void> {
  const hides = await hider()
  for (let from = 0; from < pieces.length; from++)
    for (let to = from + 1; to <= pieces.length; to++)
      if (to - from < pieces.length)
        expect([pieces.slice(from, to), hides(pieces.slice(from, to).join("_"))]).toEqual([
          pieces.slice(from, to),
          false,
        ])
  const name = [...(prefix === "" ? [] : [prefix]), ...pieces].join("_")
  expect([name, hides(name)]).toEqual([name, true])
}

describe("a secret word split by punctuation", () => {
  it.each(
    (
      "p_asswords pas_scode pas_scodes mne_monic cs_rf xs_rf sign_ature to_tp se_ssid phps_essid " +
      "jses_sionid pas_sport coor_dinates pas_sphrase sec_rets cre_dential cre_dentials coo_kies " +
      "author_ization e_mail e_mails pho_ne te_lephone"
    ).split(" "),
  )("hides %s", async (name) => {
    await hiddenOnlyAsAWhole("", name.split("_"))
  })
})

describe("a word that hides only as the whole name", () => {
  it.each(
    "p_an p_in i_p ses_sion s_id d_ob t_el mo_bile l_at l_ng l_on au_th to_kens se_ss pa_ss p_w s_ig".split(
      " ",
    ),
  )("hides %s, and not the same pieces after another word", async (name) => {
    await hiddenOnlyAsAWhole("", name.split("_"))
    const hides = await hider()
    expect(hides(`zz_${name}`)).toBe(false)
  })
})

describe("a word that hides when it ends the name", () => {
  it.each("ip pin dob tel pan lat lng lon sid".split(" "))("hides client_%s", async (word) => {
    const hides = await hider()
    expect(hides(`client_${word}`)).toBe(true)
    expect(hides(`client_${word}_`)).toBe(true)
    expect(hides(`${word}_client`)).toBe(false)
  })
})

describe("two or three words that name a secret together", () => {
  it.each(
    (
      "access_to_ken refresh_to_ken id_to_ken auth_to_ken pass_code recovery_code backup_code mfa_code " +
      "seed_phrase api_key private_key access_key account_key signing_key encryption_key ses_sion_key " +
      "auth_key ses_sion_id ses_siont_oken ses_sioncoo_kie ses_sionsec_ret card_number credit_card " +
      "debit_card pin_code account_number routing_number connection_string connection_uri database_url " +
      "db_url first_name last_name full_name given_name family_name birth_date date_of_birth " +
      "postal_code zip_code national_id tax_id social_security driver_licence drivers_license " +
      "pass_port_no pass_port_id mobile_number pho_ne_number card_holder sha_redacc_esskey"
    ).split(" "),
  )("hides %s after other words", async (name) => {
    const hides = await hider()
    expect(hides(`x_y_${name}`)).toBe(true)
    expect(hides(`x_y_${name}_z`)).toBe(true)
  })

  it("keeps the same words when other words stand between them", async () => {
    const hides = await hider()
    expect(hides("x_y_api_q_key")).toBe(false)
    expect(hides("x_y_date_of_q_birth")).toBe(false)
  })
})

describe("what may follow token, email or phone", () => {
  const words = (
    "count type limit length size expiry expires expiration expired ttl kind usage budget endpoint url " +
    "id max min verified confirmed sent template subject model brand duration timeout age lifetime " +
    "refreshed created updated name format version"
  ).split(" ")

  it.each(words)("keeps email_%s and hides email_%s with another word", async (word) => {
    const hides = await hider()
    expect(hides(`email_${word}`)).toBe(false)
    expect(hides(`email_q${word}`)).toBe(true)
  })

  it.each(["email", "emails", "phone", "telephone"])("keeps %s_count", async (word) => {
    const hides = await hider()
    expect(hides(`${word}_count`)).toBe(false)
    expect(hides(`${word}_value`)).toBe(true)
  })
})

describe("a fact about a secret", () => {
  it.each("password passwd secret cookie cookies credential token passport".split(" "))(
    "keeps has_%s and hides %s",
    async (word) => {
      const hides = await hider()
      expect(hides(`has_${word}`)).toBe(false)
      expect(hides(word)).toBe(true)
    },
  )

  it.each("has is can should requires require allow".split(" "))(
    "keeps %s_password",
    async (ask) => {
      const hides = await hider()
      expect(hides(`${ask}_password`)).toBe(false)
    },
  )

  it.each(
    (
      "policy enabled disabled required set length name names id version count rules strength field " +
      "label visible exists changed updated type limit expiry"
    ).split(" "),
  )("keeps password_%s", async (fact) => {
    const hides = await hider()
    expect(hides(`password_${fact}`)).toBe(false)
  })

  it("reads an empty piece before the first word as nothing", async () => {
    const hides = await hider()
    expect(hides("_has_password")).toBe(false)
    expect(hides("password_policy_")).toBe(false)
  })

  it("needs a secret word, and no session", async () => {
    const hides = await hider()
    expect(hides("is_email")).toBe(true)
    expect(hides("session_cookie_policy")).toBe(true)
  })
})

describe("how a name is cut into words", () => {
  it("keeps a run of capitals together", async () => {
    const hides = await hider()
    expect(hides("client_IP")).toBe(true)
    expect(hides("XMLPin")).toBe(true)
    expect(hides("HASPassword")).toBe(false)
  })
})

describe("long names in one run", () => {
  it("hides a secret part inside a word of 8 characters or more", async () => {
    const hides = await hider()
    expect(hides("xxpasswd")).toBe(true)
    expect(hides("myapikey")).toBe(true)
    expect(hides("clientpasswordx")).toBe(true)
    expect(hides("clientsecret")).toBe(true)
    expect(hides("clienttoken")).toBe(true)
  })

  it("keeps the same part inside a word of 7 characters or fewer", async () => {
    const hides = await hider()
    expect(hides("xpasswd")).toBe(false)
    expect(hides("xtaxid")).toBe(false)
  })
})
