# Adopting error-cap

1. Install it: `npm install @maverickcer/error-cap`. It has no runtime dependency.
2. Define the errors a module can raise with `defineError`. Give each a message id, a next step for the reader and a fix for the developer.
3. Wrap the risky call: `const [data, error] = await tryCatch(() => work(), { definitions })`.
4. Send `toClientError(error)` to the client and `toLogProperties(error)` to your logger. Never send logger fields to a client.
5. Add a message map with `createMessageResolver` when you want server-side translation.
6. Roll out one boundary at a time, starting with the one that shows users the worst messages. Run `npx @maverickcer/error-cap docs --check` in CI once a module is covered.

## Requirements

- Node.js 22 or later

## Install

```sh
npm install @maverickcer/error-cap
```

## What installing it adds

Generated from `package.json` by `internal-package-contract generate`; give each dependency's reason in
`docs/surface.json` under `"dependencies"`.

<!-- ipc:begin dependencies -->

Installing `@maverickcer/error-cap` installs no other packages. It names 1 optional peer, which you install yourself when you use the part that needs it.

| Package      | Kind          | Range   | Why                                                                                                                   |
| ------------ | ------------- | ------- | --------------------------------------------------------------------------------------------------------------------- |
| `typescript` | optional peer | `>=5.4` | Optional peer, used only by the build-time `npx @maverickcer/error-cap docs` command to read exported function types. |

<!-- ipc:end dependencies -->
