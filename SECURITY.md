# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a vulnerability

Please do not report vulnerabilities in public issues or pull requests.

Use [GitHub private vulnerability reporting](https://github.com/BlueHeartsWorkShop/typed-topic-socket/security/advisories/new). Include the affected version, a description of the impact, and steps to reproduce. You will receive updates in the advisory thread, and a fix and disclosure will be coordinated there.

## Scope notes

`typed-topic-socket` is a transport client. Your application and server remain responsible for the following:

- **Authentication and authorization.** The server must authorize every `join` and `event` frame.
- **Payload validation.** TypeScript event maps are not checked at runtime. Validate incoming event payloads and `request` replies.
- **Transport security.** Use `wss://` in production. Avoid long-lived credentials in URLs, which are often logged.
