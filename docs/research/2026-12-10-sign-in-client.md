# Which sign-in client and identity providers should school-os use, and how should they be set up?

Question: sign-in already runs on Better Auth with Google for staff, an email link for parents and a development picker (`apps/server/src/auth.ts`, ADR 0010, issue 109). Which Google OAuth client and consent-screen setup should the beta and later schools use, should we run one shared client or one per school, which other sign-in methods matter for a K-12 school, and which Better Auth settings should change?

Builds on [Integrations and standards](2026-12-08-school-platform-integrations.md) §1-2, which already settles: Better Auth in the app, OIDC as the seam for other identity providers, an Internal consent screen in the school's own Google Cloud project for a self-hosting school, one verified External project for a shared hosted service, and the Trusted setting for students under 18. This note does not repeat those sources; it adds the details and the choice.

Not verified:

- **Maximum redirect URIs per Google OAuth client.** Google's client page lists the rules for a redirect URI but no maximum, and no maximum number of clients per project. Microsoft states its limit (256). A shared Google client with one redirect URI per school may hit an unpublished cap.
- **Whether an Internal app still needs the Trusted setting for students under 18.** Google's under-18 page says those students are "blocked from using unconfigured third-party apps"; it does not say whether an app the school's own organization owns counts as third-party. The default value of the under-18 setting is also not stated.
- **What a user sees on the consent screen when an External app has no brand verification.** Google says only that missing branding "might result in decreased user trust".
- **Sign in with Apple details.** Apple's pages did not render for the fetch tool, so the paid-membership requirement and the private email relay are from general knowledge, not checked. App Review guideline 4.8 was read only through a summary.
- **Home-screen web apps on iOS opening email links in Safari instead of the installed app** (so the session lands in the wrong place). Not checked against a WebKit source; test it on a phone before relying on email links for installed-app users.

## Answer

1. **Beta: one Google OAuth client of type Web application, made in the pilot school's own Google Cloud project, with the consent screen set to Internal.** Only the school's Workspace accounts can use it, Google shows no unverified-app warning, there is no 100-user cap and no 7-day expiry, and no verification of any kind is needed, even after Classroom or Drive scopes are added. This is what `docs/deploy.md` already asks for; add the user type and the Admin-console step.
2. **Later: keep one client per school, owned by the school, as the default for both self-hosted and hosted schools.** A shared External client run by us would show our brand, put every school's redirect URI in one client with an unpublished cap, and make us pass Google's verification for every sensitive scope (and a yearly CASA security assessment for any restricted scope) for all schools at once. Offer a shared client only if small hosted schools find the setup too hard, and then only with sign-in scopes. Moving to per-school clients needs `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` to move from the server environment into each school's settings, because one server process serves several schools.
3. **Keep the email link for parents now; add an email code (OTP) next, and passkeys after that.** Better Auth's link is consumed by the first GET request, and Microsoft Defender scans links in email before delivery, so a link scanner can burn a parent's link. A six-digit code survives scanners and works when the email is read on another device. Passkeys make repeat sign-in one tap once a parent has signed in once. Add Microsoft Entra only when a Microsoft 365 school joins, through the same per-school pattern. Skip Apple: the app requires an account the school already holds, and Apple's private relay hides the email address that school-os uses to find the person.
4. **Change three Better Auth settings now:** `requireEmailVerification: true` on Google, `prompt: "select_account"` on Google, and `storeToken: "hashed"` on the email link. Leave `hd` unset (sign-in is already limited to people the school added) and leave account linking at its default, which already links Google to an email-link account with the same verified address.

## 1. The Google OAuth client

### Client type

- Use **Web application**. Google's server-side flow says "Select the **Web application** application type" and describes the flow as "designed for applications that can store confidential information and maintain state" (https://developers.google.com/identity/protocols/oauth2/web-server). Better Auth's Google provider uses this flow.
- The **Sign in with Google button and One Tap** (Google Identity Services) use the same Web application client ID (https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) but return an ID token to the page: "the authentication API can only return ID tokens which are used to sign in to your website, whereas the authorization API can only return code or access tokens" (https://developers.google.com/identity/gsi/web/guides/overview). Google tells new apps to "always enable FedCM" (same page); iOS needs redirect mode "due to ITP", and "Android and iOS webviews are not supported for user sign-in" (https://developers.google.com/identity/gsi/web/guides/supported-browsers). One Tap would save staff one click but adds a Google script to every page and a second sign-in path. **Skip it**; the redirect flow works everywhere, including inside a Capacitor shell later.

### Consent screen: user type and publishing status

| Setting | What Google says | Source |
|---|---|---|
| Internal | "Projects associated with a Google Cloud Organization can configure **Internal** users to limit authorization requests to members of the organization." Others get an `org_internal` error. | https://support.google.com/cloud/answer/15549945 |
| External | "available to any user with a Google Account." | same |
| Testing status | Up to 100 test users; "A test user consumes a project's test user quota once added." Authorizations "expire seven days from the time of consent". **Exception:** if the app asks only for `openid`, `email` and `profile`, "your users do not need to be in the trusted user list, they will not see a warning message, and their authorizations will not expire after 7 days." | same; https://developers.google.com/identity/protocols/oauth2 (refresh token expiration) |
| External, in production, sign-in scopes only | "if your app utilizes only non-sensitive scopes, it is not mandatory for your app to complete the app verification process." To show an app name and logo, the app needs the "lighter-weight" **brand verification** (automated in minutes, manual review 2-3 business days). | https://support.google.com/cloud/answer/13463073; https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification |
| Sensitive or restricted scopes | Both need OAuth app verification. Restricted scopes that reach data through a server also need a security assessment, repeated "at least every 12 months", plus a demo video and a Limited Use privacy policy. | https://support.google.com/cloud/answer/13463073; https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification |

What this means for us (analysis): for sign-in alone, even an External client needs no verification and has no user cap, only brand verification if we want our name shown. Verification starts to matter **when we add Classroom, Drive or Calendar scopes** (see the integrations note for which scopes are sensitive). An Internal client skips all of it, which is why the school-owned client is the cheaper path for the Google modules too.

### Redirect URIs and client housekeeping

- Rules: HTTPS except `localhost`; "Hosts cannot be raw IP addresses"; the domain must be on the public suffix list; no wildcards; no fragments or path traversal. Changes take "5 minutes to a few hours" to apply. A client unused for six months is deleted automatically, and a client can hold at most two secrets, which allows rotation without downtime (https://support.google.com/cloud/answer/15549257).
- No published cap on redirect URIs per client (see Not verified).
- Our redirect URI is `https://<school host>/auth/callback/google` (Better Auth `basePath: "/auth"` in `auth.ts`). For development, add `http://localhost:5173/auth/callback/google` to a separate development client, not the school's.

### The school's Admin console

- Workspace for Education: "Users designated as under 18 by the age-based access setting are blocked from using unconfigured third-party apps." The admin can tick "Allow users to access third-party apps that only request basic info needed for Sign in with Google", or configure the app by its OAuth client ID with one of: **Trusted** (any Google data), **Limited** (unrestricted data only), **Specific Google data** (named scopes; "You must include the Google sign-in scope"), or **Blocked**. The school, not us, "is responsible for obtaining parental consent, if required by applicable law" (https://knowledge.workspace.google.com/admin/getting-started/editions/manage-access-to-unconfigured-third-party-apps-for-users-designated-as-under-18).
- A school that restricts API access lets in "Only internal and third-party apps configured with a Trusted or Specific Google data access setting" (https://knowledge.workspace.google.com/admin/apps/control-which-apps-access-google-workspace-data).
- Recommendation: once students sign in, have the admin set the school-os client to **Specific Google data** with only the sign-in scopes, and widen it when a Google module needs more. This is the narrowest setting that works, and it is the same step whether the client is Internal or ours.

## 2. One shared client or one per school

| | One client per school (school's project, Internal) | One shared client run by us (External) |
|---|---|---|
| Brand on Google's screens | The school's own project name | Ours, after brand verification; one brand for every school (the consent screen belongs to the project: https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification) |
| Who can sign in with Google | That school's Workspace accounts only | Any Google account, including parents' Gmail |
| Verification for Classroom/Drive scopes | None (Internal) | Ours, for all schools; CASA yearly for any restricted scope |
| Redirect URIs | One or two per client | One per school in one client; cap not published |
| Admin-console step | Possibly Trusted / Specific data (see Not verified) | Required in every school with under-18 users |
| Setup work | The school's admin makes a project and pastes two values; a guided page in school-os can walk them through it | None for the school |
| Fits self-hosting | Yes, the same steps | No: a self-hoster cannot use our secret |
| Code change | Move the Google ID and secret from the environment into per-school settings | None |

**Recommend one client per school**, owned by the school. It keeps each school's Google relationship with the school (principles: "Easy to host, upgrade and move"), avoids any Google verification on our side, and is the only path self-hosters have anyway, so we build and document one path, not two. Parents losing "Sign in with Google" for Gmail is a small cost: they use the email sign-in, which is what the plan expected for parents.

## 3. Other sign-in methods

| Method | Verdict | Why | Source |
|---|---|---|---|
| Email link (now) | **Keep** | Works for every parent with an email address the school has. | `auth.ts` |
| Email code (OTP) | **Add next** | Better Auth's link endpoint is a GET and "tokens are consumed atomically on the first verification call", so any scanner that fetches the link uses it up. Microsoft Defender Safe Links scans "URLs ... prior to message delivery" and detonates unknown URLs "asynchronously in the background". A typed code is not a URL, works when the email is read on a phone but the app is open on a laptop (or the reverse), and gives 3 attempts by default (`allowedAttempts`, 6 digits, 5 minutes). Send both in one email: the link for most people, the code as a fallback. | https://github.com/better-auth/better-auth/blob/v1.7.30/packages/better-auth/src/plugins/magic-link/index.ts; https://learn.microsoft.com/en-us/defender-office-365/safe-links-about; https://www.better-auth.com/docs/plugins/email-otp |
| Passkeys | **Add after OTP** | Separate package `@better-auth/passkey`, set per host with `rpID`. A person adds a passkey after a first sign-in, so it fits "nobody signs up". Good for parents on phones and for the installed app. | https://www.better-auth.com/docs/plugins/passkey |
| Microsoft Entra ID | **When a Microsoft 365 school joins** | Use `/organizations` if personal Microsoft accounts are not wanted; validate the issuer against the tenant (`tid`). Users can consent to basic sign-in by default, but Microsoft recommends allowing user consent "only for applications that have been published by a verified publisher", so a school's admin may need to consent. Up to 256 redirect URIs per app registration for work or school accounts. Per-school registration in the school's tenant follows the same pattern as Google. | https://learn.microsoft.com/en-us/entra/identity-platform/howto-convert-app-to-be-multi-tenant; https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent; https://learn.microsoft.com/en-us/entra/identity-platform/reply-url |
| Other school SSO (Clever, ClassLink, Keycloak) | **Later, per school** | Better Auth's Generic OAuth plugin adds any OAuth 2.0 / OIDC provider "with PKCE and issuer validation enabled by default"; the SSO plugin (`@better-auth/sso`) registers OIDC or SAML providers per organization at run time. For one database per school, Generic OAuth per school instance is the smaller fit. | https://www.better-auth.com/docs/plugins/generic-oauth; https://www.better-auth.com/docs/plugins/sso |
| Sign in with Apple | **Skip** | Guideline 4.8 exempts "an education, enterprise, or business app that requires the user to sign in with an existing education or enterprise account", which covers a later App Store build (read through a summary; see Not verified). Its private relay address would not match the email the school holds. | https://developer.apple.com/app-store/review/guidelines/#login-services |
| Google One Tap | **Skip** | See §1. | — |

## 4. Better Auth settings

Checked against Better Auth 1.7.30 (the version in `pnpm-lock.yaml`).

- **Account linking.** On by default. An OAuth sign-in links to an existing user with the same email when the provider is in `trustedProviders` **or** reports the email verified, **and** the local user's email is verified (`requireLocalEmailVerified`, default `true`) (https://github.com/better-auth/better-auth/blob/v1.7.30/packages/better-auth/src/oauth2/link-account.ts). Users made by an email link or the dev picker are verified, and Google reports `email_verified`, so a teacher who used an email link and then Google ends up with one account. The email link finds the user by address, so the reverse order also works. **No change needed.** Do not add Google to `trustedProviders`; it would allow linking even when Google says the address is unverified. Linking never changes the local `email` or `emailVerified` (https://www.better-auth.com/docs/concepts/users-accounts).
- **`requireEmailVerification` on Google: turn on.** It defaults to `false`; with it on, an unverified Google email gets `?error=email_not_verified` instead of a session (https://www.better-auth.com/docs/authentication/google; `link-account.ts` lines 665-690). Today `auth.ts` creates a user for any Google email that matches a person, verified or not.
- **`hd`: leave unset for now.** Better Auth sends it as a hint and enforces it on the ID token; `hd: "*"` accepts any Workspace domain and tokens without `hd` are rejected (https://github.com/better-auth/better-auth/blob/v1.7.30/packages/core/src/social-providers/google.ts). Google: "You can't rely on the domain of the `email` claim to identify users of Google Workspace ... use the `hd` claim instead" (https://developers.google.com/identity/openid-connect/openid-connect). We match people by verified email, not by domain, so `hd` adds nothing for security. Set it to the school's domain only if a school wants Google sign-in for its own accounts alone; with an Internal client Google already enforces that.
- **`prompt: "select_account"`: turn on.** Staff often have a personal and a school Google account in one browser; this always shows the account chooser (https://www.better-auth.com/docs/authentication/google; values: https://developers.google.com/identity/protocols/oauth2/web-server). Do not add `consent` or `accessType: "offline"` until a Google module needs refresh tokens.
- **Email link: `storeToken: "hashed"`.** The default stores the token in plain text in the verification table; hashing means a database leak does not leak live links. `expiresIn` defaults to 300 seconds, which matches the email text ("for a few minutes"). `allowedAttempts` is ignored (source above).
- **Session lifetime.** Default `expiresIn` 7 days, renewed when used after `updateAge` (1 day) (https://www.better-auth.com/docs/concepts/session-management). Keep the default: a parent who checks weekly stays signed in, and `school-os revoke-sessions` already ends every session in a breach. Revisit for shared classroom devices.

## 5. Beta setup, step by step

Done by the pilot school's Workspace admin, or by us with their admin role:

1. In Google Cloud Console, signed in with the school's Workspace account, create a project inside the school's organization.
2. Google Auth Platform → Audience: user type **Internal**. Branding: app name "school-os" (or the school's name), support email, the school's domain.
3. Data access: scopes `openid`, `email`, `profile` only.
4. Clients → Create client → **Web application**. Authorized redirect URI: `https://<pilot host>/auth/callback/google`. Copy the ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Admin console → Security → API controls → App access control: find the client ID and set **Specific Google data** with the sign-in scope (or Trusted), before any student signs in.
6. Set `SMTP_URL` and `MAIL_FROM` for parents' email links (already in `docs/deploy.md`).
7. Code (a separate PR): `requireEmailVerification: true` and `prompt: "select_account"` on Google, `storeToken: "hashed"` on the email link. Then update `docs/deploy.md` with steps 2, 3 and 5.

**Defer:** email OTP (next, before parents use it widely), passkeys, per-school Google settings in the control database (needed when a second school with its own Google project shares a server), Entra, Generic OAuth SSO, and any Google API scopes. **Skip:** One Tap, Apple, a shared External client.

Checked against [principles](../principles.md) ("The technology should not get in the way": staff press one button, parents get a link or a code, nobody makes a password; "Easy to host, upgrade and move": the school owns its Google project and nothing depends on ours) and [privacy](../privacy.md) (the only data Google returns is name, email and picture; no new processor is added; the narrowest Admin-console setting is used).

## Sources

- https://support.google.com/cloud/answer/15549945 (app audience, testing limits)
- https://support.google.com/cloud/answer/13463073 (verification)
- https://support.google.com/cloud/answer/15549257 (OAuth clients, redirect URI rules)
- https://developers.google.com/identity/protocols/oauth2 (refresh token expiration)
- https://developers.google.com/identity/protocols/oauth2/web-server (client type, `prompt`)
- https://developers.google.com/identity/protocols/oauth2/production-readiness/brand-verification
- https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification
- https://developers.google.com/identity/openid-connect/openid-connect (`hd`, `email_verified`)
- https://developers.google.com/identity/gsi/web/guides/overview, …/get-google-api-clientid, …/supported-browsers, …/fedcm-migration
- https://knowledge.workspace.google.com/admin/getting-started/editions/manage-access-to-unconfigured-third-party-apps-for-users-designated-as-under-18
- https://knowledge.workspace.google.com/admin/apps/control-which-apps-access-google-workspace-data
- https://learn.microsoft.com/en-us/entra/identity-platform/howto-convert-app-to-be-multi-tenant
- https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/configure-user-consent
- https://learn.microsoft.com/en-us/entra/identity-platform/publisher-verification-overview
- https://learn.microsoft.com/en-us/entra/identity-platform/reply-url
- https://learn.microsoft.com/en-us/defender-office-365/safe-links-about
- https://developer.apple.com/app-store/review/guidelines/#login-services
- Better Auth 1.7.30 source: https://github.com/better-auth/better-auth/blob/v1.7.30/packages/better-auth/src/oauth2/link-account.ts, …/packages/core/src/social-providers/google.ts, …/packages/better-auth/src/plugins/magic-link/index.ts
- Better Auth docs (v1.7.15 via Context7): https://www.better-auth.com/docs/authentication/google, …/concepts/users-accounts, …/concepts/session-management, …/reference/options, …/plugins/email-otp, …/plugins/magic-link, …/plugins/passkey, …/plugins/generic-oauth, …/plugins/sso
