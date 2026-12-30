# Security

## Supported versions

InkRivet has no stable version yet. Fixes are made only on the `main` branch.

## Reporting a vulnerability

Do not open a public issue. Use **Report a vulnerability** in the
[Security tab](https://github.com/Khr0x/inkrivet/security) of the repository. If you do not see that button, ask the
maintainer, [@Khr0x](https://github.com/Khr0x), for a private way to send it, without giving details.

Please include what someone could do with it, the steps to reproduce it, and the commit you tried it on. Never test on
sites or data that are not yours.

## Running it safely

- The proxy must reject `/internal/*` from outside, and append the visitor's address to `X-Forwarded-For`.
- `INKRIVET_SERVICE_TOKEN` must be long, random and different on each installation.
- In S3, the bucket must be private: the original photos are never published.

[`deploy/vps/inkrivet.env.example`](deploy/vps/inkrivet.env.example) explains each of these settings.
