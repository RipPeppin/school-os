# Which integrations, standards and data-portability paths does the new school platform need?

Question: for a free, open-source LMS + SIS that the pilot school runs first and other schools may self-host or rent, what sign-in, Google and Microsoft APIs, ed-tech standards, migration paths, payments and notification channels should it support, and where should the adapter seams go?

Related research (linked, not repeated): [Canvas LMS features](2026-12-08-canvas-lms-features.md) (Canvas's Google integrations, LTI services, the list of Google APIs a custom build needs), [Google Classroom capabilities](2026-12-08-google-classroom-capabilities.md) (Classroom API resources, limits, SIS grade export, OneRoster partner rules), [Unified school stack](2026-12-07-unified-school-stack.md) (School Pro facts), [MindPlay data access](2026-12-01-mindplay-data-access.md), [Florida student privacy](2026-11-30-florida-student-privacy.md). The school's own Workspace setup: [`01-tech/workspace/README.md`](../01-tech/workspace/README.md).

## Not verified

- **Sensitivity class of Calendar, Classroom and Admin SDK scopes.** Google's Drive and Gmail scope pages label each scope non-sensitive, sensitive or restricted; the Calendar and Classroom scope pages I read do not. Google says the Cloud Console shows the class when you add a scope. Not checked in a console.
- **Khan Academy LTI 1.3.** Its districts page is JavaScript-only and showed no integration text; search found only community forum posts. Unknown whether Khan Academy offers LTI 1.3 to any LMS, let alone a custom one.
- **Whether Google Assignments LTI, IXL or any vendor tool will accept a new, non-listed LMS.** Google names only Canvas, Schoology and Moodle; IXL names Canvas and Brightspace for LTI 1.3. LTI is a standard, so a certified platform *should* work, but vendors may whitelist platforms. Ask each vendor.
- **MindPlay and LTI.** MindPlay's support pages describe rostering through Clever and ClassLink only. No LTI found. That Clever/ClassLink can in turn read from a OneRoster SIS was not checked on their sites.
- **FACTS Management APIs.** FACTS's public pages describe tuition plans, financial aid and an "Integrations" hub but publish no API docs. Whether FACTS can import/export with a non-partner SIS is unknown.
- **Step Up For Students EMA API.** The provider handbook describes school actions inside EMA (enrollment confirmation, invoices). No API or bulk file format was found. Treat it as manual entry unless Step Up says otherwise.
- **School Pro export format.** Still unknown; see [unified-school-stack](2026-12-07-unified-school-stack.md) "Not verified".
- **Email provider prices other than Resend's free tier and SES tiers**, and Twilio's per-carrier fees: pricing pages are long and change; check before choosing.
- **Ed-Fi relevance to Florida private schools.** Not checked; Ed-Fi targets state and district reporting.
- **CASE frameworks for Florida B.E.S.T. standards** (whether Florida publishes them in CASE format): not checked.
- Legal points below (parental consent for third-party apps, Step Up's statutory deadlines) are quoted from vendor documents. This is research, not legal advice; an attorney should confirm.

## Answer

1. **Auth: use Better Auth** (MIT, TypeScript). One library covers Google with enforced `hd` domain check, Microsoft Entra (`tenantId: "common"` for multi-tenant), per-organization OIDC and SAML 2.0 SSO with DNS domain verification, magic-link email and passkeys for parents, and an organization plugin that maps to "one school = one tenant". Auth.js is now part of Better Auth; Lucia is deprecated. An external IdP (Keycloak, Zitadel, Authentik) is only worth it if a school demands one; keep OIDC as the seam so it can be plugged in later.
2. **Google: each self-hosting school makes its own Google Cloud project, owned by its Workspace org, with an "Internal" consent screen.** Internal apps skip OAuth verification and the 100-user cap. A shared multi-tenant SaaS needs one "External" project that passes verification for sensitive scopes, and a security assessment plus yearly re-verification if it ever asks for a restricted scope (full `drive`, `gmail.readonly`, and so on). Design to avoid restricted scopes: `drive.file`, `calendar.app.created` or `calendar.events.owned`, `gmail.send` (or plain SMTP), read-only Classroom and Directory scopes.
3. **Students under 18 in Workspace for Education are blocked from unconfigured third-party apps.** The school's admin must mark the platform's OAuth client "Trusted" (or "Limited") in the Admin console. This is a one-time install step for every school, self-hosted or not.
4. **Standards to build in:** OneRoster 1.2 (rostering + gradebook, REST and CSV) as the platform's public data API, LTI 1.3 + Advantage (Deep Linking, AGS, NRPS) as a *platform*, Common Cartridge import for Canvas/Moodle courses, QTI 3 for quiz import/export. xAPI/cmi5, CASE and Ed-Fi can wait. There is **no maintained TypeScript LTI platform library**; all npm LTI 1.3 packages are tool-side, so the platform side is custom code on top of `jose`/`openid-client`.
5. **Migration in:** Classroom via the API (needs teacher or admin consent; read-only is enough) or Takeout JSON; Canvas via the Content Exports API (`common_cartridge`, `qti`, `zip`); School Pro by asking the vendor for an export.
6. **Payments: Stripe** (ACH Direct Debit 0.8% capped at $5; cards 2.9% + $0.30; Connect for a multi-school platform). Step Up For Students scholarships flow through Step Up's EMA portal, not through the platform; the platform should record scholarship credits on the family ledger.
7. **Notifications:** email first (generic SMTP adapter; Workspace SMTP relay, SES, Resend, Postmark or Cloudflare Email Sending behind it), web push with VAPID second, SMS (Twilio, needs A2P 10DLC registration) and WhatsApp (per-message, template-only outside a 24-hour window) as optional modules.

## Sources

Identity
- https://developers.google.com/identity/openid-connect/openid-connect
- https://learn.microsoft.com/en-us/entra/identity-platform/howto-convert-app-to-be-multi-tenant
- https://www.better-auth.com/docs/authentication/google
- https://www.better-auth.com/docs/authentication/microsoft
- https://www.better-auth.com/docs/plugins/sso
- https://www.better-auth.com/docs/plugins/organization
- https://www.better-auth.com/docs/plugins/magic-link
- https://www.better-auth.com/docs/plugins/passkey
- https://github.com/better-auth/better-auth
- https://authjs.dev/
- https://lucia-auth.com/
- https://github.com/panva/openid-client
- https://github.com/keycloak/keycloak
- https://github.com/zitadel/zitadel
- https://github.com/goauthentik/authentik
- https://github.com/ory/kratos

Google
- https://support.google.com/cloud/answer/13463073 (OAuth app verification)
- https://support.google.com/cloud/answer/13464323 (when verification is not needed)
- https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- https://developers.google.com/workspace/calendar/api/auth
- https://developers.google.com/workspace/gmail/api/auth/scopes
- https://developers.google.com/workspace/classroom/guides/auth
- https://developers.google.com/workspace/admin/directory/v1/guides/authorizing
- https://support.google.com/a/answer/162106 (domain-wide delegation)
- https://support.google.com/a/answer/13288950 (unconfigured third-party apps, users under 18)
- https://developers.google.com/workspace/marketplace/how-to-publish
- https://developers.google.com/workspace/marketplace/about-app-review
- https://support.google.com/a/answer/2956491 (SMTP relay)
- https://support.google.com/a/answer/166852 (Gmail sending limits)
- https://support.google.com/edu/classroom/answer/10204459 (Classroom Takeout)
- https://support.google.com/edu/assignments/answer/9381694 (Assignments LTI with Canvas)
- https://workspaceupdates.googleblog.com/2026/05/workspace-assignments-lti-and-gemini-lti-for-moodle.html

Microsoft
- https://learn.microsoft.com/en-us/schooldatasync/overview-of-school-data-sync
- https://learn.microsoft.com/en-us/graph/education-concept-overview
- https://learn.microsoft.com/en-us/graph/api/resources/educationassignment
- https://learn.microsoft.com/en-us/graph/api/user-post-events
- https://learn.microsoft.com/en-us/graph/api/driveitem-copy

Standards and tools
- https://www.1edtech.org/standards/lti
- https://www.1edtech.org/standards/oneroster
- https://www.1edtech.org/standards/qti/index
- https://www.1edtech.org/standards/cc
- https://www.1edtech.org/standards/case
- https://www.ed-fi.org/what-is-ed-fi/
- https://github.com/adlnet/xAPI-Spec
- https://aicc.github.io/CMI-5_Spec_Current/
- https://www.ixl.com/membership/administrators/tech-integration (read in a browser; JavaScript page)
- https://support.mindplay.com/s/article/Administration-Clever and https://support.mindplay.com/s/article/Administration-Classlink (browser)
- npm registry search for "lti platform", "lti 1.3" (2026-12-08): https://www.npmjs.com/package/ltijs, https://www.npmjs.com/package/lti-core, https://www.npmjs.com/package/@lti-tool/core

Migration
- https://canvas.instructure.com/doc/api/content_exports.html

Payments
- https://docs.stripe.com/payments/ach-direct-debit
- https://stripe.com/pricing
- https://docs.stripe.com/connect
- https://www.stepupforstudents.org/handbook-web/private-school-provider-handbook/
- https://factsmgt.com/intelligence/financial/ (browser)

Notifications
- https://resend.com/pricing
- https://postmarkapp.com/pricing
- https://aws.amazon.com/ses/pricing/
- https://developers.cloudflare.com/email-service/
- https://www.twilio.com/en-us/sms/pricing/us
- https://www.twilio.com/docs/messaging/compliance/a2p-10dlc
- https://datatracker.ietf.org/doc/html/rfc8292
- https://developers.facebook.com/docs/whatsapp/pricing/

---

## 1. Sign-in

### What each identity source needs

| Source | How | Notes | Source |
|---|---|---|---|
| Google Workspace (staff, students) | OpenID Connect. Send `hd=example.org` (or `hd=*` for any Workspace org) to tune the account picker, and **check the `hd` claim in the ID token**. | Google: don't use the email domain to identify Workspace users; use `hd`. The request parameter is only a UI hint; the token claim "can be trusted". | https://developers.google.com/identity/openid-connect/openid-connect |
| Microsoft Entra ID (other schools on M365) | OIDC against `https://login.microsoftonline.com/organizations` (work/school only) or `/common` (also personal accounts). Validate the issuer per tenant (`tid`). | Multi-tenant apps must handle multiple issuer values and user vs admin consent. | https://learn.microsoft.com/en-us/entra/identity-platform/howto-convert-app-to-be-multi-tenant |
| Any other school IdP | Generic OIDC or SAML 2.0 per school. | — | Better Auth SSO, below |
| Parents and guardians (not in the school's Workspace) | Email magic link; passkeys (WebAuthn) as the upgrade. Social sign-in (personal Google, Microsoft) optional. | Keeps parents out of the school's Workspace licence count. | Better Auth magic-link and passkey docs |

### TypeScript libraries

| Option | What it covers | Status | Source |
|---|---|---|---|
| **Better Auth** | Google provider with `hd` option that Better Auth **enforces on the returned ID token** (`hd: "*"` allows any Workspace domain; tokens without `hd` are rejected). Microsoft provider with `tenantId` (`common` or a tenant ID). SSO plugin: per-organization OIDC or SAML 2.0 providers registered at runtime, SP- and IdP-initiated SAML, Single Logout, DNS domain verification. Organization plugin: members, teams, roles, invitations. Magic-link plugin (`sendMagicLink` callback, so any mail adapter). Passkey plugin built on SimpleWebAuthn. | MIT, ~31k GitHub stars | https://www.better-auth.com/docs/authentication/google; …/authentication/microsoft; …/plugins/sso; …/plugins/organization; …/plugins/magic-link; …/plugins/passkey; https://github.com/better-auth/better-auth |
| Auth.js | OAuth/OIDC providers and email sign-in. | "The Auth.js project is now part of Better Auth." | https://authjs.dev/ |
| Lucia | — | "Lucia was deprecated in March 2025." The site now offers a single-file session example and the "Auth Book" as learning material. | https://lucia-auth.com/ |
| openid-client (panva) | Low-level, spec-strict OIDC/OAuth client. | MIT. Good building block (and for LTI), not a full auth system. | https://github.com/panva/openid-client |
| Keycloak | External IdP, Java. | Apache-2.0 | https://github.com/keycloak/keycloak |
| Zitadel | External IdP built "starting with multi-tenancy". | AGPL-3.0 | https://github.com/zitadel/zitadel |
| Authentik | External IdP. | Open core with an enterprise offering | https://github.com/goauthentik/authentik |
| Ory Kratos | Identity server. | Apache-2.0, but SAML, SCIM and organization SSO are listed as enterprise-only features | https://github.com/ory/kratos |

**Recommendation (analysis):** Better Auth inside the app. It is TypeScript, has every needed method, and its organization model fits multi-tenancy. An external IdP adds a second server to run and back up, which works against "easy self-hosting". Keep the boundary at OIDC so a school with Keycloak or Entra just registers it as an SSO provider.

## 2. Google APIs

### Verification rules (applies to every Google API below)

- Sensitive or restricted scopes need OAuth app verification; non-sensitive scopes don't (https://support.google.com/cloud/answer/13463073).
- Restricted scopes need re-verification every year and a security assessment (same page).
- **Verification is not needed** for (https://support.google.com/cloud/answer/13464323):
  - **Internal apps**: project owned by the Workspace org, consent screen set to internal. No unverified-app screen and no 100-user cap, but only that org's users can sign in.
  - Apps an admin has marked **trusted** in the Admin console, or **admin-installed from the Marketplace** (Google discloses the unverified status during install).
  - Testing apps and apps with fewer than 100 users (users click through an "unverified app" warning).
- **Users designated under 18 are blocked from any third-party app the admin hasn't configured** as Trusted, Limited or Blocked. "Trusted" lets the app request restricted and unrestricted Google data; "Limited" only unrestricted data. An optional setting allows apps that only ask for basic sign-in info. Google adds that the organization is responsible for parental consent where the law requires it (https://support.google.com/a/answer/13288950).
- **Domain-wide delegation**: a super admin enters the service account's or OAuth client's client ID and the exact scopes in the Admin console. The app can then act as any user in the domain (https://support.google.com/a/answer/162106).
- **Marketplace**: a *private* listing is available to the publisher's own org immediately; a *public* listing goes through Google review, and a common rejection reason is incomplete OAuth verification. Public/private can't be changed after publishing (https://developers.google.com/workspace/marketplace/how-to-publish; https://developers.google.com/workspace/marketplace/about-app-review).

**What a self-hosting school does itself (analysis from the rules above):** create a Google Cloud project in its own Workspace org, enable the APIs it wants, make an OAuth client with an Internal consent screen, paste the client ID/secret into the platform, then in the Admin console mark that client Trusted (needed for students under 18) and, only if it wants background sync, grant domain-wide delegation to a service account. The platform should ship a step-by-step setup page for this.

**A hosted multi-school service** needs one External project, verification for every sensitive scope it requests, and a Trusted entry in every customer school's Admin console. A public Marketplace listing gives admins a one-click install.

### Per API

| Need | API and scopes | Class | Notes | Source |
|---|---|---|---|---|
| Put due dates and events in Google Calendar | Calendar API. Narrow scopes exist: `calendar.app.created` ("make secondary Google calendars, and see, create, change, and delete events on them"), `calendar.events.owned` (events on calendars you own), or broad `calendar.events`. | Not shown on the docs page (see Not verified) | **iCal feed vs push:** an iCal feed needs no Google API and no consent, but Google refreshes subscribed feeds slowly (see [Canvas file](2026-12-08-canvas-lms-features.md) §4). Push with `calendar.app.created` gives each user a "School" calendar the app fully controls and nothing else. | https://developers.google.com/workspace/calendar/api/auth |
| Give each student a copy of a Doc, collect it | Drive API. `drive.file` = non-sensitive: files the app creates or the user opens with the app or the Picker. `drive.appdata` also non-sensitive. Full `drive` and `drive.readonly` are **restricted**. | Non-sensitive / restricted | With `drive.file`, the teacher picks the template in the Picker, the app copies it (as the teacher, or as each student with the student's token) and shares it. Copies made by the app stay within `drive.file`. A Classroom-style "copy owned by the student" without each student signing in needs domain-wide delegation (analysis). | https://developers.google.com/workspace/drive/api/guides/api-specific-auth |
| Import Classroom courses, rosters, coursework, grades | Classroom API: `classroom.courses.readonly`, `classroom.rosters.readonly`, `classroom.coursework.students.readonly`, `classroom.topics.readonly`, `classroom.announcements.readonly`, `classroom.guardianlinks.students.readonly`, `classroom.profile.emails`, … | Not shown | Read-only is enough for migration. Resource details and limits are in the [Classroom file](2026-12-08-google-classroom-capabilities.md) §5. | https://developers.google.com/workspace/classroom/guides/auth |
| Sync users, groups, org units | Admin SDK Directory: `admin.directory.user.readonly`, `admin.directory.group.readonly`, `admin.directory.orgunit.readonly` | Not shown | Calls must run as an admin or via domain-wide delegation. | https://developers.google.com/workspace/admin/directory/v1/guides/authorizing |
| Send mail as the school | Gmail API `gmail.send` is **sensitive**; `gmail.compose`, `gmail.readonly`, `gmail.modify` are **restricted**. Alternative: Workspace **SMTP relay** at `smtp-relay.gmail.com` (port 587 with TLS), configured by the admin. | Sensitive | Normal Gmail sending: 2,000 messages per user per day. Through the SMTP relay: up to 10,000 messages per user per 24 hours, 10,000 unique recipients, 100 recipients per SMTP transaction. Plain SMTP keeps Gmail scopes out of the OAuth app entirely. | https://developers.google.com/workspace/gmail/api/auth/scopes; https://support.google.com/a/answer/2956491; https://support.google.com/a/answer/166852 |

## 3. Microsoft 365 equivalents (brief)

| Need | Microsoft piece | Notes | Source |
|---|---|---|---|
| Sign-in | Entra ID OIDC, multi-tenant endpoint | See §1 | https://learn.microsoft.com/en-us/entra/identity-platform/howto-convert-app-to-be-multi-tenant |
| Calendar push | Graph `POST /users/{id}/events`, permission `Calendars.ReadWrite` | — | https://learn.microsoft.com/en-us/graph/api/user-post-events |
| Copy a file per student | Graph `driveItem: copy`, permission `Files.ReadWrite` (or `.All`) | — | https://learn.microsoft.com/en-us/graph/api/driveitem-copy |
| Rosters into Teams | **School Data Sync** ingests from an **SDS v2.1 CSV** or a **OneRoster API** source and provisions classes in Microsoft 365. | So a platform that exposes OneRoster 1.2 lets M365 schools feed Teams without custom Microsoft code (analysis). | https://learn.microsoft.com/en-us/schooldatasync/overview-of-school-data-sync |
| Teams assignments | Graph education API: classes, assignments (created as draft, then published), submissions. | Only needed if a school wants work to appear in Teams. | https://learn.microsoft.com/en-us/graph/education-concept-overview; https://learn.microsoft.com/en-us/graph/api/resources/educationassignment |

## 4. Ed-tech standards

| Standard | What it is | Use in the platform | Source |
|---|---|---|---|
| **LTI 1.3 + LTI Advantage** | Connects tools to a platform without separate logins. Security on OAuth2 + JWT. Advantage = Assignment and Grade Services 2.0 (gradebook columns and scores), Names and Role Provisioning 2.0 (roster), Deep Linking 2.0 (teacher picks content in the tool). Optional: Dynamic Registration, Submission Review, Course Groups, Proctoring. | Be an LTI **platform**. Dynamic Registration makes tool setup a paste-a-URL step. | https://www.1edtech.org/standards/lti |
| **OneRoster 1.2** | Exchange of rosters, course materials and grades. Three services (Rostering, Gradebook, Resources), each in REST and CSV; plus an Assessment Results profile. | Expose OneRoster 1.2 REST + CSV export as the public data API. Feeds Microsoft SDS, and is what Google requires of SIS partners (see [Classroom file](2026-12-08-google-classroom-capabilities.md) §4). | https://www.1edtech.org/standards/oneroster |
| Ed-Fi | Open data standard and API suite for SIS-to-district/state data, a Dell Foundation initiative. | Later, only if a state or district asks. | https://www.ed-fi.org/what-is-ed-fi/ |
| **QTI 3.0** | Exchange of items, tests and results between authoring tools, item banks and test delivery. | Quiz import/export; Canvas exports quizzes as QTI (§5). | https://www.1edtech.org/standards/qti/index |
| **Common Cartridge** (1.4 at Candidate Final; Thin CC for link collections) | Package to export and import a whole course between LMSs and repositories. | Course import from Canvas and Moodle; also an export format so schools can leave. | https://www.1edtech.org/standards/cc |
| xAPI 2.0 / cmi5 | xAPI: learning-activity statements to a Learning Record Store (now an IEEE standard). cmi5: xAPI profile for content launched from an LMS. | Later; only matters for packaged e-learning content. | https://github.com/adlnet/xAPI-Spec; https://aicc.github.io/CMI-5_Spec_Current/ |
| CASE | Machine-readable academic standards and competency frameworks. | Later: tag assignments to standards for standards-based reports. | https://www.1edtech.org/standards/case |

### Which tools the school might plug in

| Tool | LTI 1.3? | Other routes | Source |
|---|---|---|---|
| Google Assignments (Google Workspace LTI: Assignments, Drive, Meet, Gemini LTI) | Yes, but Google lists only Canvas, Schoology and (since May 2026) Moodle | — | https://support.google.com/edu/assignments/answer/9381694; https://workspaceupdates.googleblog.com/2026/05/workspace-assignments-lti-and-gemini-lti-for-moodle.html |
| IXL | Yes for Canvas and D2L Brightspace | Clever and ClassLink rostering + SSO; OneRoster SFTP from an SIS; Google Classroom roster import; Google/Clever/ClassLink SSO | https://www.ixl.com/membership/administrators/tech-integration |
| MindPlay | None found | Clever and ClassLink rostering | https://support.mindplay.com/s/article/Administration-Clever; https://support.mindplay.com/s/article/Administration-Classlink |
| Khan Academy | Not verified | — | — |

**Consequence (analysis):** LTI alone will not connect the pilot school's current tools. Google sign-in (SSO) plus a OneRoster export (directly, or via Clever/ClassLink) covers more of them. Build LTI, but don't count on it for MindPlay or Google Assignments.

### TypeScript LTI libraries

All maintained npm LTI 1.3 packages found on 2026-12-08 are **tool-side**: `ltijs` ("turn your web application into a LTI 1.3 Learning Tool"), `@lti-tool/core`, `lti-core` (which explicitly lists "the platform (LMS) side of LTI" as out of scope, apart from a fake platform for tests), `@atomicjolt/*` (https://www.npmjs.com/package/ltijs; https://www.npmjs.com/package/lti-core; https://www.npmjs.com/package/@lti-tool/core). No TS platform-side library was found. The platform side (OIDC third-party login initiation, signed `id_token` launch, JWKS, AGS/NRPS endpoints, Deep Linking return) must be written; `jose` or `openid-client` handle the JWT/OIDC parts, and `lti-core/testing` or a real tool can test it.

## 5. Migration in

| From | Route | What comes over | Source |
|---|---|---|---|
| Google Classroom | Classroom API (read-only scopes, teacher or admin consent) | Courses, rosters, coursework, submissions and grades, guardians; not the calculated overall grade | [Classroom file](2026-12-08-google-classroom-capabilities.md) §5 |
| Google Classroom | Google Takeout (per user; super admin can export the whole org) | Teacher: class info, Drive folder info, grade categories and weights, people with roles incl. guardians, announcements, assignments, questions, materials, submissions with grades, comments and rubric scores. Student: posts and submissions. Format is JSON (forum report). | https://support.google.com/edu/classroom/answer/10204459 |
| Canvas | Content Exports API, `export_type` = `common_cartridge` (.imscc course), `qti` (quizzes) or `zip` (files); `select` limits it to chosen objects | Course content. Grades would come from the Canvas REST API instead (not read here). | https://canvas.instructure.com/doc/api/content_exports.html |
| Moodle and others | Common Cartridge | Course content | https://www.1edtech.org/standards/cc |
| School Pro | Vendor export, format unknown | Ask in writing | [unified-school-stack](2026-12-07-unified-school-stack.md) |

## 6. Payments

### Stripe

- ACH Direct Debit from US bank accounts: **0.8%, capped at $5.00**. Domestic cards **2.9% + $0.30** (https://stripe.com/pricing).
- ACH funds settle in **up to 4 business days**; Stripe also offers Instant Bank Payments and Financial Connections for bank verification (https://docs.stripe.com/payments/ach-direct-debit).
- **Connect** is Stripe's product for SaaS platforms and marketplaces: each school becomes a connected account, money goes to the school, and the platform can take a fee (https://docs.stripe.com/connect). Additional pricing applies when the platform handles pricing for its merchants (https://stripe.com/pricing).

Analysis: a self-hosted school uses its own Stripe account (plain API keys). A hosted multi-school service uses Connect. Keep both behind one payment adapter.

### Florida scholarships (Step Up For Students)

From the 2026-27 provider handbook (https://www.stepupforstudents.org/handbook-web/private-school-provider-handbook/):
- Step Up is the state-approved Scholarship Funding Organization for FTC, FES-EO and FES-UA. These "allow families to pay private school tuition and fees".
- Everything runs in **EMA (Education Market Assistant)**. Parents apply and **approve private school tuition and fee payments** there. **Schools may not create or manage EMA accounts** or use a parent's login.
- Schools confirm enrollment and submit invoices in EMA, tied to yearly funding timelines. Payments are **quarterly**; for Quarter 1 2026-27, enrollment approved by both parent and school by 30 September 2026.
- The handbook says Florida law requires the SFO to verify eligibility at least 30 days before each quarterly payment, with a new public-school attestation / withdrawal-proof step from 2026-27. (Research, not legal advice; an attorney should confirm.)

Analysis: the platform cannot automate EMA (no API found). It should let the business office record "scholarship expected / received" per student and quarter as a payer on the family ledger, so the parent's balance shows what remains.

### FACTS Management

FACTS sells tuition payment plans, incidental billing, financial aid and scholarship-eligibility verification, "PCI Level 1 compliant and SSAE 18 audited" (https://factsmgt.com/intelligence/financial/). No public API docs found. Treat FACTS as something a school uses *instead of* the platform's billing module; at most, import a CSV of payments.

## 7. Notifications

| Channel | Facts | Source |
|---|---|---|
| Email via provider | **Resend**: free plan with 100 emails/day, SMTP relay and REST API. **Amazon SES**: per-1,000-email tiered pricing. **Postmark**: priced by monthly volume, free trial. | https://resend.com/pricing; https://aws.amazon.com/ses/pricing/; https://postmarkapp.com/pricing |
| Cloudflare Email Service | Email Sending is in **beta**, on Workers Free and Paid; on Free it sends only to verified destination addresses. Send through a Workers binding, REST API or **authenticated SMTP**. Email Routing handles inbound mail. | https://developers.cloudflare.com/email-service/ |
| Workspace SMTP relay | See §2: free with Workspace, admin-configured | https://support.google.com/a/answer/2956491 |
| SMS (Twilio) | US long code **$0.0083 per segment** plus per-carrier fees. **Anyone sending application SMS over a 10DLC number to the US must register for A2P 10DLC** (brand + campaign); unregistered traffic gets extra fees and filtering. | https://www.twilio.com/en-us/sms/pricing/us; https://www.twilio.com/docs/messaging/compliance/a2p-10dlc |
| Web push | VAPID (RFC 8292) lets an application server identify itself to push services; works for an installed PWA on Chromebooks and phones with no third-party account. | https://datatracker.ietf.org/doc/html/rfc8292 |
| WhatsApp Business Platform | Since 1 July 2025, Meta charges **per delivered message**, by category and market. Business-initiated messages must be **templates** (Marketing, Utility, Authentication). Free-form messages only inside a 24-hour customer service window after the user writes. **Utility templates sent within an open window are free** (since 1 July 2025). Rate cards for 47 markets, updated 1 January 2027. | https://developers.facebook.com/docs/whatsapp/pricing/ |

Analysis: email covers every family and costs nearly nothing; push is free and instant for app users; SMS and WhatsApp add registration work and per-message cost, so they belong in optional modules a school turns on.

---

## Integration plan (analysis)

### Core vs modules

| Core (in every install) | Modules (turn on per school) |
|---|---|
| Better Auth with password-less parent sign-in (magic link, passkeys) | Google Workspace module: Google sign-in, Directory sync, Calendar push, Drive copies, Classroom import |
| Generic OIDC/SAML SSO per school | Microsoft 365 module: Entra sign-in, Graph calendar, OneDrive, SDS via OneRoster |
| OneRoster 1.2 REST + CSV export (rostering, gradebook) | LTI 1.3 platform (Advantage services, Dynamic Registration) |
| iCal feed per user/class | Stripe payments (direct or Connect) |
| Email over SMTP | SMS (Twilio), WhatsApp, other email APIs |
| Web push (VAPID) | Common Cartridge / QTI / Takeout / Canvas importers (one-off tools) |
| Full data export (OneRoster CSV + Common Cartridge + QTI) | Scholarship ledger (Step Up), FACTS CSV import |

### Adapter seams

| Seam | Interface (shape) | First adapter | Later adapters |
|---|---|---|---|
| Identity provider | OIDC/SAML provider config per tenant; claims → user + role | Google (`hd` enforced) | Entra, generic OIDC/SAML, external Keycloak/Zitadel |
| Directory sync | list users, groups/OUs; diff → create/suspend | Google Admin SDK (read-only, DWD) | OneRoster CSV/REST import, Graph |
| Calendar sync | upsert/delete event on a user's calendar; feed URL | iCal feed (no API) | Google `calendar.app.created`, Graph `Calendars.ReadWrite` |
| File storage | put/get object; "copy template for student, share, collect" | Local disk / S3-compatible for uploads | Google Drive (`drive.file`), OneDrive |
| Email | send(message) | SMTP (works with Workspace relay, SES, Resend, Postmark, Cloudflare) | Provider HTTP APIs |
| Messaging | send(channel, template, vars) | Web push | Twilio SMS, WhatsApp templates |
| Payment | create charge/invoice, webhook → ledger entry | Stripe (school's own keys) | Stripe Connect; manual entries (scholarships, FACTS) |
| LTI | tool registration, launch, AGS/NRPS/Deep Linking | Custom platform code on `jose` | — |
| Import | source → internal course/roster/grade model | Classroom API | Takeout JSON, Common Cartridge, QTI, Canvas API, School Pro export |

### v1 at the pilot school vs later

**v1 (pilot school only, self-hosted, Google):**
1. Google sign-in for staff and students through the school's own Internal OAuth client; admin marks it Trusted. Magic link + passkeys for parents.
2. Directory sync from Google (read-only) to create staff/student accounts.
3. One-time Classroom import (read-only API, or Takeout as backup) and School Pro import from whatever export the vendor gives.
4. iCal feeds first; Calendar push with `calendar.app.created` once the Trusted setting is in place.
5. Drive "copy per student" with `drive.file` only.
6. Email through Workspace SMTP relay or one provider; web push.
7. Stripe ACH + cards with the school's own account; manual scholarship entries.
8. OneRoster 1.2 CSV export from day one, so data can leave.

**Later (other schools / hosted):** Entra and generic SAML; Stripe Connect; OneRoster REST API (unlocks Microsoft SDS and Clever/ClassLink-style rostering); LTI 1.3 platform with Dynamic Registration and 1EdTech certification; Common Cartridge/QTI import and export; Google OAuth verification and a public Marketplace listing for a hosted service; SMS/WhatsApp modules; CASE standards tagging; xAPI and Ed-Fi only on demand.
