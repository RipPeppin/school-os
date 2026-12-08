# How should the school platform be made modular?

Checked 2026-12-08. Purpose: decide the module model for the planned open-source school platform (LMS + SIS in one). It builds on [2026-12-08-canvas-lms-features.md](2026-12-08-canvas-lms-features.md) (what Canvas does, LTI) and sits beside [2026-12-08-school-platform-frontend-stack.md](2026-12-08-school-platform-frontend-stack.md) and [2026-12-08-school-platform-hosting-and-licensing.md](2026-12-08-school-platform-hosting-and-licensing.md), written in parallel. Those files own the framework and hosting choices; this one owns the module model.

Terms follow the `codebase-design` vocabulary: **module** (interface + implementation), **interface** (everything a caller must know), **depth** (behaviour per unit of interface), **seam** (where an interface lives), **adapter** (what fills a seam), **leverage** and **locality**. "Plugin", "extension" and "app" are kept only when quoting a system's own name.

## Not verified

- **SvelteKit.** I did not read SvelteKit docs. Its routing and code-splitting claims are left out.
- **Module Federation costs.** The Module Federation guide was read only for what it is. Costs listed below (shared-dependency versioning, runtime loading) are my analysis, not quoted from its docs.
- **Fedena today.** The `projectfedena/fedena` repo was last pushed 2020-05-18 (checked with `gh api`). Its plugin registry was read from source. I did not check whether a maintained fork exists.
- **openSIS.** Read from the `OS4ED/openSIS-Classic` source only (`Menu.php`, `modules/attendance/Menu.php`). I found no plugin or install API, but did not read every file.
- **Gibbon core modules.** The core modules in `GibbonEdu/core/modules/` have no `manifest.php`; only "Additional" modules do (checked in the starter module repo). How core modules register their actions (probably the install SQL) was not checked.
- **Performance numbers.** No benchmark was run. "Zero JS for a module a role cannot use" is a design target derived from the router docs, not a measured result.
- **Moodle Events API page.** The `moodledev.io` events page URLs I tried returned 404. Event observers are cited from the common-files page (`db/events.php`) instead.

## Answer

1. **Every system that stays modular for years uses a declarative manifest that the host reads without running module code.** Moodle's `version.php` "must never contain `require_once`" and is a plain data file; VS Code's `contributes` and `activationEvents` are JSON in `package.json`; Odoo's `__manifest__.py` is a dict; Grafana's `plugin.json` declares roles, nav pages and extension targets. The host builds menus, permissions and install order from data, and loads code only when needed.
2. **Permissions: capabilities, not roles, are the unit modules add.** Moodle modules declare capabilities with default grants per role archetype in `db/access.php`; Gibbon modules declare actions with `defaultPermissionTeacher/Student/Parent`; Grafana plugins declare RBAC roles with default grants. Roles are just admin-editable bundles of capabilities. Record-level rules (Odoo record rules, Backstage conditional decisions) cover "a parent sees only their own children" without a full ABAC engine.
3. **UI visibility should follow from capabilities, computed on the server.** Backstage's newest frontend system gates each page with `if: { permissions: ... }` and loads it with `loader: () => import(...)`, evaluated once when the app tree is prepared. Combined with route-level code splitting (TanStack Router `autoCodeSplitting`, React Router `patchRoutesOnNavigation`), a module the user cannot use contributes no nav entry and no component JS.
4. **Each module owns its tables. Other modules reach it only through its interface or its events.** Medusa enforces this ("modules can't access resources … from other modules") and links data across modules with link tables. Backstage backend plugins "only communicate … over the network". The opposite (Odoo `_inherit`, Frappe "last writer wins" overrides, WordPress filters) gives great reach and poor locality.
5. **The gradebook seam already exists twice in the wild.** Moodle's `grade_update($source, $courseid, $itemtype, $itemmodule, $iteminstance, …)` lets any activity push grades into one gradebook; LTI AGS models the same thing as line items (columns), results (cells) and scores. Our gradebook should expose one interface shaped like AGS, so quizzes, assignments and LTI tools are all adapters at the same seam.
6. **v1: first-party modules only, in one repo, registered at build time; third parties integrate out of process (LTI 1.3, webhooks, REST).** In-process third-party code is not safely sandboxable in JS today: Directus runs extensions "inside the Directus server" unless they opt into a scoped sandbox, and Grafana's frontend sandbox, after a public preview, "has been deprecated and will be removed in Grafana 13.4".
7. **Anti-patterns to avoid:** named hook soup (WordPress actions/filters, Frappe `hooks.py`, Fedena's `respond_to? "student_profile_hook"` probing), "last writer wins" overrides, config-mutating plugins that can change anything (Payload), and extension points with dozens of placements (Canvas lists 38).

The proposed module model is at the end.

## Sources

Read for this note (2026-12-08):

- Moodle: https://moodledev.io/docs/apis/plugintypes, https://moodledev.io/docs/apis/plugintypes/mod, https://moodledev.io/docs/apis/subsystems/access, https://moodledev.io/docs/apis/commonfiles, https://moodledev.io/docs/apis/core/hooks, https://github.com/moodle/moodle/blob/main/public/lib/gradelib.php (`grade_update` docblock)
- Odoo 18: https://www.odoo.com/documentation/18.0/developer/reference/backend/module.html, https://www.odoo.com/documentation/18.0/developer/tutorials/server_framework_101/12_inheritance.html, https://www.odoo.com/documentation/18.0/developer/reference/backend/security.html
- Frappe: https://docs.frappe.io/framework/user/en/basics/apps, https://docs.frappe.io/framework/user/en/python-api/hooks, https://docs.frappe.io/framework/user/en/bench/guides/setup-multitenancy
- Canvas: https://developerdocs.instructure.com/services/canvas/external-tools/lti/placements/file.placements_overview.md, https://developerdocs.instructure.com/services/canvas/external-tools/lti/file.lti_dev_key_config.md, https://developerdocs.instructure.com/services/canvas/resources/feature_flags
- 1EdTech: https://www.imsglobal.org/spec/lti/v1p3, https://www.imsglobal.org/spec/lti-ags/v2p0
- VS Code: https://code.visualstudio.com/api/references/contribution-points, https://code.visualstudio.com/api/references/activation-events, https://code.visualstudio.com/api/advanced-topics/extension-host
- Backstage: https://backstage.io/docs/backend-system/architecture/plugins, https://backstage.io/docs/backend-system/architecture/extension-points, https://backstage.io/docs/frontend-system/architecture/extensions, https://backstage.io/docs/frontend-system/architecture/plugins, https://backstage.io/docs/permissions/concepts
- CMS and commerce: https://directus.io/docs/guides/extensions/overview, https://directus.io/docs/guides/extensions/api-extensions/sandbox, https://docs.strapi.io/cms/plugins-development/developing-plugins, https://docs.strapi.io/cms/plugins-development/server-api, https://payloadcms.com/docs/plugins/overview, https://docs.medusajs.com/learn/fundamentals/modules, https://docs.medusajs.com/learn/fundamentals/modules/isolation, https://docs.medusajs.com/learn/fundamentals/module-links
- Grafana: https://grafana.com/developers/plugin-tools/key-concepts/plugin-types-usage, https://grafana.com/developers/plugin-tools/reference/plugin-json, https://grafana.com/docs/grafana/latest/administration/plugin-management/plugin-frontend-sandbox/
- School systems (source): https://github.com/GibbonEdu/module-gibbonStarterModule/blob/main/Module%20Name/manifest.php, https://github.com/GibbonEdu/core/tree/HEAD/modules, https://github.com/OS4ED/openSIS-Classic/blob/HEAD/Menu.php, https://github.com/OS4ED/openSIS-Classic/blob/HEAD/modules/attendance/Menu.php, https://github.com/projectfedena/fedena/blob/master/lib/fedena_plugin.rb
- Frontend: https://vite.dev/guide/features (Glob Import), https://tanstack.com/router/latest/docs/framework/react/guide/code-splitting, https://reactrouter.com/api/data-routers/createBrowserRouter, https://module-federation.io/guide/start/index.html
- Anti-patterns and sandboxing: https://developer.wordpress.org/plugins/hooks/, https://extism.org/docs/overview, https://shopify.dev/docs/apps/build/functions

## 1. What the systems do

### Moodle

- **Many typed module kinds, each a narrow seam.** Activity modules (`mod`, "Forum, Quiz and Assignment"), blocks ("small information-displays or tools that can be moved around pages"), local plugins ("generic plugins for local customisations"), and separate gradebook import, export and report types. https://moodledev.io/docs/apis/plugintypes
- **Manifest is data.** `version.php` holds version, dependencies, minimum Moodle version and maturity, and "must never contain `require_once` … It is parsed in performance-sensitive bootstrap paths and must remain a plain data file with no side-effects." The `db/` folder holds `install.xml` (schema), `upgrade.php` (migrations), `access.php` (capabilities), `install.php` / `uninstall.php` hooks, `events.php` (event observers), `messages.php` (notification types) and `tasks.php` (scheduled tasks). https://moodledev.io/docs/apis/commonfiles
- **Capabilities.** "Moodle uses a role-based access control model. Entities are represented by contexts which are arranged into a tree-like hierarchy" (system, user, course category, course, module, block). "A Role is a set of capability definitions"; roles "can be overridden by contexts further down the tree". A module declares each capability with `riskbitmask`, `captype` (read/write), `contextlevel` and `archetypes` (default grants, e.g. `'editingteacher' => CAP_ALLOW`). Code checks `has_capability('mod/folder:managefiles', $context)`. https://moodledev.io/docs/apis/subsystems/access
- **Feature probing.** An activity declares what it supports through `[modname]_supports($feature)` returning true/false for constants such as `FEATURE_GROUPS`, `FEATURE_COMPLETION`, `FEATURE_MOD_PURPOSE`. https://moodledev.io/docs/apis/plugintypes/mod
- **Hooks replaced callbacks.** The Hooks API (PSR-14) is "a replacement for some of the lib.php based one-to-many plugin callbacks". Plugins register in `db/hooks.php`; admins can reorder or disable a callback through `$CFG->hooks_callback_overrides`. https://moodledev.io/docs/apis/core/hooks
- **Gradebook seam.** `grade_update($source, $courseid, $itemtype, $itemmodule, $iteminstance, $itemnumber, $grades, $itemdetails)`: "Submit new or update grade; update/create grade_item definition." `$source` is e.g. `'mod/assignment'`; "Manual, course or category items can not be updated by this function." https://github.com/moodle/moodle/blob/main/public/lib/gradelib.php

### Odoo

- **Manifest fields:** `name`, `version`, `depends`, `data` (always loaded), `demo`, `auto_install`, `external_dependencies`, `application`, `assets`, `installable`, and `pre_init_hook` / `post_init_hook` / `uninstall_hook`. "When a module is installed, all of its dependencies are installed before it." https://www.odoo.com/documentation/18.0/developer/reference/backend/module.html
- **Link modules.** `auto_install` "is generally used for 'link modules' implementing synergetic integration between two otherwise independent modules. For instance `sale_crm` depends on both `sale` and `crm` … without either `sale` or `crm` being aware of one another." Same page. This is the cleanest pattern found for cross-module glue.
- **Data model extension by inheritance.** A module can "modify the behavior of a model defined in another module" (classic `_inherit`), and overriding CRUD methods must "**always** call `super()` to avoid breaking the flow". https://www.odoo.com/documentation/18.0/developer/tutorials/server_framework_101/12_inheritance.html
- **Permissions.** Access rights "grant access to an entire model" per group and "are additive"; record rules are "conditions which must be satisfied", evaluated "record-by-record", using a domain predicate. https://www.odoo.com/documentation/18.0/developer/reference/backend/security.html

### Frappe / ERPNext

- **Per-site install.** "To use an app, it must be installed on a site. Installing an app on a site means creating the models … which means creating database tables in the site database" (`bench --site site_name install-app custom_app`). https://docs.frappe.io/framework/user/en/basics/apps. Several sites can run on one bench (DNS- or port-based multitenancy). https://docs.frappe.io/framework/user/en/bench/guides/setup-multitenancy
- **Dependencies:** `required_apps = ["erpnext"]` in `hooks.py`. https://docs.frappe.io/framework/user/en/python-api/hooks
- **Hooks.** `frappe.get_hooks` collects a value from every app; "the implementation of the hook is totally dependent on how the author of the feature intended it to be used." Conflicts use "last writer wins … Last installed app on site will have highest priority". `doc_events` with `"*"` runs on every DocType's CRUD. Same page.

### Canvas

- **Feature options** are flags with `applies_to` (SiteAdmin, RootAccount, Account, Course, User, InheritableUser) and states `off`, `allowed`, `on`; a flag set by a parent account in any state other than `allowed` cannot be changed below it. https://developerdocs.instructure.com/services/canvas/resources/feature_flags
- **LTI placements** "determine where an External Tool is visible to users". Canvas lists 38, one of them deprecated (course navigation, account navigation, editor button, assignment selection, homework submission, …). https://developerdocs.instructure.com/services/canvas/external-tools/lti/placements/file.placements_overview.md
- **Visibility by permission.** A placement's `required_permissions` "limits tool visibility to users with certain permissions". Tools request OAuth scopes such as `…/lti-ags/scope/lineitem`. https://developerdocs.instructure.com/services/canvas/external-tools/lti/file.lti_dev_key_config.md
- **LTI 1.3 trust model.** "Platforms in LTI act as OpenID Providers and LTI Messages are OpenID tokens"; the tool is a separate web app. https://www.imsglobal.org/spec/lti/v1p3
- **AGS.** "A line item is usually a column in the tool platform's gradebook"; "A result is usually a cell … unique for a specific line item and user"; tools POST scores. Line items can be created declaratively through Deep Linking. https://www.imsglobal.org/spec/lti-ags/v2p0

### VS Code

- **Contribution points** "are a set of JSON declarations … in the `contributes` field of the `package.json`", with `when` clauses for conditional enablement. https://code.visualstudio.com/api/references/contribution-points
- **Activation events** declare when code loads. `*` (startup) is for use "only when no other activation events combination works"; since 1.74 contributed commands, views and languages activate the extension without a separate event. https://code.visualstudio.com/api/references/activation-events
- **Out-of-process host.** The Extension Host keeps extensions from "impacting startup performance", "slowing down UI operations" and "modifying the UI", and loads them lazily. https://code.visualstudio.com/api/advanced-topics/extension-host

### Backstage

- **Backend plugins are isolated.** "Each plugin operates completely independently … they only communicate with each other through network calls." Plugins declare dependencies on core services via `registerInit({ deps })` and keep state "in an external service, such as a database". https://backstage.io/docs/backend-system/architecture/plugins
- **Extension points.** A plugin registers an extension point; modules extend it and are "completely initialized before" the plugin's `init`. "Designing the extension point interface requires careful consideration. It is a public API surface that your plugin will need to maintain over time." https://backstage.io/docs/backend-system/architecture/extension-points
- **Frontend extensions** form a tree. Each has an attachment point, can be disabled ("it will not be instantiated"), and can be conditionally enabled with `if: { featureFlags: …, permissions: … }`, with `loader: () => import('./ExamplePage')`. "Conditions are evaluated when the app tree is prepared"; a permission change needs a reload. https://backstage.io/docs/frontend-system/architecture/extensions
- **Permissions.** "Policies are responsible for decisions and plugins … for enforcing them." Conditional decisions "delegate evaluation to the plugin that owns the corresponding resource", which "avoids coupling between policies and resource schemas". https://backstage.io/docs/permissions/concepts

### Directus, Strapi, Payload, Medusa, Grafana

- **Directus**: app extensions (interfaces, displays, layouts, panels, modules, themes) and API extensions (hooks, endpoints, operations). "Extensions execute code inside the Directus server." https://directus.io/docs/guides/extensions/overview. Opt-in sandbox: "Sandboxed API Extensions run in an isolated environment and must request permission scopes"; only JS built-ins are available, and scopes cover `log`, `sleep` and `request`. https://directus.io/docs/guides/extensions/api-extensions/sandbox
- **Strapi**: a plugin has an Admin Panel API and a Server API; the server entry exports `register()`, `bootstrap()`, `destroy()`, `config`, `contentTypes`, `routes`, controllers, services, policies and middlewares. https://docs.strapi.io/cms/plugins-development/developing-plugins, https://docs.strapi.io/cms/plugins-development/server-api
- **Payload**: "Payload Plugins simply take in an existing config and return a modified config with new fields, hooks, collections, admin views, or anything else." https://payloadcms.com/docs/plugins/overview
- **Medusa**: "Modules can't access resources, such as services or data models, from other modules"; cross-module features use workflows; isolation lets you "replace existing modules with your custom implementation". https://docs.medusajs.com/learn/fundamentals/modules/isolation. A module link "forms an association between two data models of different modules while maintaining module isolation"; Medusa "creates a table in the database for that module link". https://docs.medusajs.com/learn/fundamentals/module-links
- **Grafana**: panel, data source and app plugins. https://grafana.com/developers/plugin-tools/key-concepts/plugin-types-usage. `plugin.json` declares `dependencies`, `includes[]` pages with `role` ("the minimum role a user must have to see this page in the navigation menu"), `action` (RBAC action) and `addToNav`; `roles[]` whose actions "must start with your plugin id", with `grants` to basic roles; and `extensions.addedComponents/addedLinks` with targets. https://grafana.com/developers/plugin-tools/reference/plugin-json. The Frontend Sandbox "has been deprecated and will be removed in Grafana 13.4"; it was off by default. https://grafana.com/docs/grafana/latest/administration/plugin-management/plugin-frontend-sandbox/

### Open-source school systems

- **Gibbon** (PHP): an additional module ships `manifest.php` with `$name`, `$version`, `$category` (menu area), `$moduleTables[]` (raw SQL; "other sql can be run, but resulting data will not be cleaned up on uninstall"), `$gibbonSetting[]`, `$hooks[]`, and `$actionRows[]`. Each action has `URLList`, `entryURL`, `menuShow`, `defaultPermissionAdmin/Teacher/Student/Parent/Support` and `categoryPermissionStaff/Student/Parent/Other`. https://github.com/GibbonEdu/module-gibbonStarterModule/blob/main/Module%20Name/manifest.php. Core modules (Attendance, Markbook, Planner, Finance, Messenger, Timetable, …) live in `modules/` without a manifest. https://github.com/GibbonEdu/core/tree/HEAD/modules
- **openSIS Classic** (PHP): fixed folders (`attendance`, `grades`, `messaging`, `scheduling`, …). `Menu.php` loops `foreach ($openSISModules as $module => $include)` and includes each `modules/$module/Menu.php`, which fills `$menu['attendance']['admin'|'teacher'|'parent']`. Per-role menus, no install API. https://github.com/OS4ED/openSIS-Classic/blob/HEAD/Menu.php, https://github.com/OS4ED/openSIS-Classic/blob/HEAD/modules/attendance/Menu.php
- **Fedena** (Rails 2): `FedenaPlugin.register=` stores menu links into fixed slots (`student_profile_more_menu`, `instant_fees_index_link`, …) and probes plugin classes with `respond_to? "student_profile_hook"`, `"dashboard_layout_left_sidebar"` and others. https://github.com/projectfedena/fedena/blob/master/lib/fedena_plugin.rb

## 2. Question 1: what a module must declare

Every field below appears in at least one system above. A field earns its place only if the host needs it **before** running module code (to install, migrate, authorize or draw the menu).

| Field | Why the host needs it | Prior art |
|---|---|---|
| `id`, `version`, `name` | Identity, upgrade detection | Moodle `version.php`, Odoo `name`/`version`, Grafana `id` |
| `requires` (modules + version ranges), `coreVersion` | Install order, refuse broken sets | Odoo `depends`, Frappe `required_apps`, Moodle dependencies, Grafana `dependencies` |
| `capabilities[]` with default grants per base role, risk, scope level | Permission UI, defaults at install | Moodle `db/access.php`, Gibbon `defaultPermission*`, Grafana `roles[].grants` |
| `routes[]` / pages, each with a required capability and a lazy loader | Router, code splitting | Backstage `PageBlueprint` + `loader`, Grafana `includes[].action` |
| `nav[]` entries, each gated by capability (not by role name) | Server-built menu | Grafana `addToNav` + `role`/`action`, Gibbon `menuShow`, openSIS `$menu[...][role]` |
| `slots[]` it fills (dashboard card, course tab, student profile tab) | Typed UI composition | Backstage attachment points, Grafana `extensions.addedComponents`, Canvas placements |
| `migrations` (owned tables only) | Install, upgrade, uninstall | Moodle `install.xml`/`upgrade.php`, Frappe per-site tables, Gibbon `$moduleTables` |
| `settings` schema (per tenant, with scope: school / course / user) | Admin UI, validation | Moodle `settings.php`, Gibbon `$gibbonSetting`, Strapi `config`, Canvas `applies_to` |
| `events.emits[]`, `events.consumes[]` (typed, versioned) | Wiring, docs, compatibility check | Moodle `db/events.php`, Medusa workflows |
| `jobs[]` (schedule or trigger) | Scheduler | Moodle `db/tasks.php`, Frappe scheduler events |
| `notifications[]` (type id, default channels, who may receive) | User notification preferences | Moodle `db/messages.php` |
| `provides[]` (interfaces it implements, e.g. `gradebook.source`) | Seams with more than one adapter | Moodle `grade_update` sources, Backstage extension points |
| lifecycle (`onInstall`, `onEnable`, `onDisable`, `onUninstall`) | Seed and clean up data | Odoo `*_hook`, Moodle `db/install.php`, Strapi `register`/`bootstrap`/`destroy` |

Leave out: arbitrary CSS overrides (Fedena `css_overrides`), free-form hook lists, raw SQL strings (Gibbon), and anything that lets a module change another module's config (Payload).

## 3. Question 2: permissions and per-role UI

**Roles vs capabilities vs ABAC.**

- *Roles only* (openSIS menus keyed by `admin`/`teacher`/`parent`) are simple but force every module to know every role, and a school cannot add a "Registrar" role without code changes.
- *Capabilities* (Moodle, Gibbon actions, Grafana RBAC actions, Odoo access rights) let each module add verbs it owns, such as `attendance.take` or `gradebook.view.own_children`, with default grants per base role. Roles become data the school edits. This is the right primary model.
- *Record-level conditions* are still needed: a teacher takes attendance only for their sections, a parent sees only their children. Odoo does it with record rules on a domain predicate; Backstage returns a conditional decision that the resource-owning plugin enforces. Neither is a general ABAC engine. A small, fixed set of **relationship scopes** (`own`, `child`, `section`, `school`) attached to a capability grant covers K–12 and keeps enforcement inside the owning module, where the data lives (locality). This is analysis, not a quoted pattern.
- Moodle's context tree (system > category > course > module) is the closest fit for school > course/section > activity. Copy its idea of grants that apply at a scope, not its override-and-prohibit complexity.

**How "zero UI, zero JS" follows.**

1. The server computes the user's effective capabilities for the tenant once per session (enabled modules ∩ granted capabilities).
2. It returns a **navigation and route manifest**: only the nav entries, slots and route ids whose required capability the user holds. This is server-driven navigation. Grafana's `includes[].role/action` and Canvas's `required_permissions` hide entries the same way.
3. The client router only knows those routes. Two working techniques:
   - **TanStack Router** with `autoCodeSplitting: true` splits components into separate chunks; "critical" config (path parsing, `validateSearch`, `loader`, `beforeLoad`) stays in the main bundle. https://tanstack.com/router/latest/docs/framework/react/guide/code-splitting. So a module's route *definitions* still ship unless the route tree itself is filtered; only its components are lazy.
   - **React Router** `patchRoutesOnNavigation` lets the app "lazily define portions of the route tree on navigations". https://reactrouter.com/api/data-routers/createBrowserRouter. With it, the route tree for a module is fetched only after the server says the user may use it.
   - **Backstage** shows the same idea as one declaration: `if: { permissions: … }` plus `loader: () => import(...)`, evaluated when the app tree is prepared. https://backstage.io/docs/frontend-system/architecture/extensions
4. The server enforces every capability again on each API call. Hiding is a performance and UX feature, never the security boundary (Backstage: policies decide, plugins enforce).

**Build-time vs runtime registration.**

- *Build time*: a generated module registry. Vite's `import.meta.glob('./modules/*/module.ts')` finds every module; matches are "lazy-loaded via dynamic import and … split into separate chunks", and the pattern "must be passed as literals". https://vite.dev/guide/features. This gives full type safety across modules and one bundle graph, and is enough when all modules are in the repo.
- *Runtime*: Module Federation lets separately built apps share code "similar to microservices on the server-side". https://module-federation.io/guide/start/index.html. My analysis of its costs for this project: shared React and design-system versions must match across separately built bundles, type safety stops at the remote's edge, there is an extra runtime loader, and a broken remote fails in production instead of at build. It solves "separate teams deploy separately", a problem a single school platform built by agents in one repo does not have. **Not for v1.**

## 4. Question 3: data ownership and the gradebook seam

**Rule: a module owns its tables. No other module reads or writes them.** Other modules use the owner's typed interface (in-process function calls behind a seam) or subscribe to its events.

- Prior art for the rule: Medusa isolation; Backstage "plugins must never communicate with each other directly through code". The cost of breaking it is shown by Odoo `_inherit` and Frappe `doc_events: {"*": …}`: any module can change any model's behaviour, so knowledge about a model spreads across every installed module (no locality), and order of install changes behaviour (Frappe "last writer wins").
- Cross-module references (a quiz belongs to a course section) are foreign keys **to core tables only** (people, sections, enrollments). Module-to-module relations use link tables owned by a third "link" module, as Medusa's module links and Odoo's `auto_install` link modules do. Example: `quizzes` does not know `lesson-planning`; a `lesson-planning-quizzes` link module (auto-enabled when both are on) owns the association.
- Events are for "something happened" (`enrollment.dropped`, `attendance.marked`); interfaces are for "do this now and tell me the result". Use an outbox table written in the same transaction as the change, so an event is never lost or sent for a rolled-back change. (Analysis; standard practice, not sourced here.)

**The gradebook seam.** One deep interface, three adapters:

```ts
// owned by the gradebook module; quizzes, assignments and lti call it
interface GradebookSource {
  upsertItem(item: { sourceId: string; sectionId: string; title: string;
                     maxPoints: number; dueAt?: Date; category?: string }): Promise<ItemId>;
  publishScores(itemId: ItemId, scores: Array<{ studentId: string;
                     points: number | null; comment?: string;
                     gradingProgress: 'pending' | 'fully_graded' }>): Promise<void>;
  removeItem(itemId: ItemId): Promise<void>;
}
```

- The shape mirrors LTI AGS (line item = column, result = cell, score with grading progress; https://www.imsglobal.org/spec/lti-ags/v2p0) and Moodle's `grade_update(source, course, itemtype, itemmodule, instance, …)` (https://github.com/moodle/moodle/blob/main/public/lib/gradelib.php).
- **Adapters:** `quizzes` calls it after auto-grading; `assignments` calls it when a teacher grades; `lti` translates incoming AGS score POSTs into the same calls. Three adapters means a real seam, not a hypothetical one.
- **Depth:** weighting, categories, late policies, drop-lowest, grading schemes, posting policies and report-card rollups all stay behind the interface. Sources never see them. Like Moodle, sources cannot touch manual or category items.
- **Leverage and locality:** a new graded module (e.g. Qur'an memorisation checks) gets the full gradebook by implementing three calls, and a change to late-policy maths happens in one place.
- Report cards consume the gradebook's read interface (`termSummary(studentId, termId)`), never its tables.

## 5. Question 4: first-party vs third-party modules

| Option | Trust | Fit |
|---|---|---|
| In-process code in our repo (first-party) | Reviewed in the repo, same as core | All v1 modules |
| In-process third-party npm package | Full server access: Directus warns extensions "execute code inside the Directus server" | Not in v1 |
| In-process with JS sandbox | Directus scoped sandbox exists but limits code to JS built-ins and three scopes; Grafana deprecated its frontend sandbox | Not worth it |
| WASM functions (Extism, Shopify Functions) | Pure input → output; Shopify Functions take a JSON input from a declared query and return "a JSON document that describes the operations" | Later, for small rules (custom grade formulas, fee rules) |
| Out of process: LTI 1.3 tools | Separate app; platform is the OpenID Provider; scopes per tool | v1, for learning tools |
| Out of process: webhooks + REST/OAuth | Separate app; scoped tokens | v1, for SIS-style integrations |

Sources: https://directus.io/docs/guides/extensions/overview, https://directus.io/docs/guides/extensions/api-extensions/sandbox, https://grafana.com/docs/grafana/latest/administration/plugin-management/plugin-frontend-sandbox/, https://extism.org/docs/overview, https://shopify.dev/docs/apps/build/functions, https://www.imsglobal.org/spec/lti/v1p3.

**Versioning.** Each module has a semver version and declares `requires` ranges for core and other modules (Odoo, Moodle, Grafana all do). Events and interfaces carry their own version (`gradebook.source@1`). First-party modules version with the repo; the version still matters because tenants upgrade data through migrations.

**v1 recommendation (analysis).**

- All modules live in the platform repo, one folder each, with a `module.ts` manifest. A build step collects manifests with `import.meta.glob`.
- Tenants enable or disable modules at runtime (a row per tenant per module). Disabled means: no nav, no routes, API returns 404, jobs and consumers skip that tenant. Data stays until an explicit uninstall.
- Third parties integrate only through LTI 1.3 (with AGS, NRPS, Deep Linking), webhooks and a scoped REST API. This is the same split Canvas uses: core code plus LTI placements, with `required_permissions` on each placement.
- Keep the manifest format stable and public, so a later "installable module" path (signed packages, admin approval, maybe WASM for logic) needs no redesign.

## 6. Question 5: anti-patterns

- **Hook soup.** WordPress has "two types of hooks: Actions and Filters"; a filter "takes the info it receives, modifies it somehow, and returns it" (https://developer.wordpress.org/plugins/hooks/). Any plugin can filter any value by string name, so the interface of the host is every hook name ever fired, with no types and no owner. Frappe's `hooks.py` (meaning "totally dependent on how the author … intended it") and Fedena's `respond_to?` probing are the same pattern. Moodle moved away from string callbacks to typed hook classes for this reason ("a replacement for some of the lib.php based one-to-many plugin callbacks", https://moodledev.io/docs/apis/core/hooks).
- **Shallow plugin interfaces.** An extension point that just forwards to internals (`beforeSave(model, data)` on every model) has an interface as large as the implementation. Depth test: if deleting the extension point would only remove a pass-through, it was shallow. Fedena's fixed link slots (`instant_fees_index_link`, `online_exam_index_link`) are named after one consumer each, so every new module needs a core change.
- **Over-generic extension points.** Payload plugins return "a modified config with … anything else you can think of" (https://payloadcms.com/docs/plugins/overview): maximum reach, zero guarantees. Odoo's `_inherit` lets any module change any model. Backstage warns that an extension point "is a public API surface that your plugin will need to maintain over time" (https://backstage.io/docs/backend-system/architecture/extension-points); every generic point is a promise forever.
- **Too many placements.** Canvas has 38 LTI placements (https://developerdocs.instructure.com/services/canvas/external-tools/lti/placements/file.placements_overview.md). Start with a handful of typed slots and add one only when a second module needs it.
- **Order-dependent behaviour.** Frappe's "last writer wins … Last installed app on site will have highest priority" (https://docs.frappe.io/framework/user/en/python-api/hooks) makes behaviour depend on install history.
- **Uninstall that leaves data.** Gibbon: SQL beyond the listed tables "will not be cleaned up on uninstall" (starter manifest). Own your tables, list them, and uninstall drops exactly those.
- **Hiding as security.** A hidden menu entry is not a check; Grafana notes that with `includes[].action` "only the action is verified, not what it applies to" (https://grafana.com/developers/plugin-tools/reference/plugin-json).

## Proposed module model (analysis)

This section is my design proposal from the evidence above, not sourced fact.

### Manifest shape

```ts
// modules/attendance/module.ts
export default defineModule({
  id: 'attendance',
  version: '1.0.0',
  requires: { core: '^1.0.0', modules: { timetable: '^1.0.0' } },   // optional deps go in `enhances`
  capabilities: {
    'attendance.take':        { scope: ['section'], risk: 'write', grant: ['teacher'] },
    'attendance.view':        { scope: ['own', 'child', 'section', 'school'],
                                grant: { student: 'own', parent: 'child', teacher: 'section', admin: 'school' } },
    'attendance.codes.manage':{ scope: ['school'], risk: 'config', grant: ['admin'] },
  },
  routes: [
    { id: 'attendance.take', path: '/sections/$sectionId/attendance', needs: 'attendance.take',
      load: () => import('./ui/TakeAttendance') },
    { id: 'attendance.mine', path: '/attendance', needs: 'attendance.view',
      load: () => import('./ui/MyAttendance') },
  ],
  nav: [{ route: 'attendance.mine', area: 'main', label: 'Attendance', icon: 'calendar-check' }],
  slots: [{ slot: 'student.profile.tab', needs: 'attendance.view', load: () => import('./ui/ProfileTab') }],
  settings: { schema: AttendanceSettings, scope: 'school' },
  migrations: './db/migrations',                 // owned tables only, prefixed attendance_
  events: { emits: ['attendance.marked@1', 'attendance.absence_unexcused@1'],
            consumes: ['enrollment.dropped@1'] },
  jobs: [{ id: 'attendance.daily-absence-notice', cron: '0 10 * * 1-5' }],
  notifications: [{ type: 'attendance.absent', to: 'parent', channels: ['email', 'push'] }],
  provides: [],                                  // e.g. ['gradebook.source@1'] for quizzes
  lifecycle: { onEnable, onDisable, onUninstall },
});
```

Rules the core enforces: the manifest is data plus lazy imports (no side effects at load, as Moodle requires of `version.php`); capability ids must start with the module id (as Grafana requires); a module may only migrate tables with its own prefix; nav and slots are gated by capability, never by role name; `requires` is checked at enable time.

### Core vs modules

**Core** is what every module depends on and what no school would turn off. It must be deep: small interfaces, lots of behaviour.

- **Identity and sessions**: sign-in (Google OIDC first), accounts, sessions.
- **Tenancy**: school (tenant) record, per-tenant module enablement and settings storage, tenant isolation on every query.
- **People and relationships**: persons, guardian ↔ student links, staff.
- **Academic structure and enrollment**: school years, terms, grade levels, courses, sections, enrollments. Nearly every module needs these, so they cannot be a module without everything depending on it anyway.
- **Permissions**: roles as data, capability registry fed by manifests, scoped grants, the `can(user, capability, resource)` check, and the nav/route manifest builder.
- **Module runtime**: registry, dependency checks, migrations runner, event bus with outbox, job scheduler, slot registry.
- **Notifications**: delivery (email, push, in-app), per-user preferences by notification type. Modules declare types and emit; core delivers.
- **Audit log**: append-only record of who changed what; modules write through one call.
- **Files**: upload, storage adapter (local disk or S3-compatible), access checks delegated to the owning module.
- **Integration surface**: REST API with scoped tokens, outgoing webhooks, LTI 1.3 platform (launch, AGS, NRPS, Deep Linking). These are the third-party seams, so they belong in core.

Everything else is a module, including the gradebook. Calendar is a module that other modules feed through a `calendar.source` interface, the same pattern as the gradebook.

### First-party modules for v1

| Module | Requires | Optional (enhances) |
|---|---|---|
| `courses` (course pages, content, files) | core | `calendar` |
| `assignments` | `courses`, `gradebook` | `calendar` |
| `quizzes` | `courses`, `gradebook` | `calendar` |
| `gradebook` | core | |
| `report-cards` | `gradebook` | `attendance` |
| `attendance` | core | `timetable` |
| `timetable` | core | |
| `calendar` | core | |
| `messaging` | core | |
| `announcements` | core | `messaging` |
| `lesson-planning` | `courses` | `calendar` |
| `admissions` | core | `billing` |
| `billing` | core | |

The LTI platform is core (section 5), so LTI tools reach the gradebook through the same `gradebook.source` seam without a module dependency.

```mermaid
graph TD
  core[core: identity, tenancy, people, enrollment, permissions, notifications, audit, files, API/LTI]
  courses --> core
  gradebook --> core
  attendance --> core
  timetable --> core
  calendar --> core
  messaging --> core
  announcements --> core
  admissions --> core
  billing --> core
  assignments --> courses
  assignments --> gradebook
  quizzes --> courses
  quizzes --> gradebook
  reportcards[report-cards] --> gradebook
  lessonplanning[lesson-planning] --> courses
  core -. "LTI AGS scores via gradebook.source" .-> gradebook
  attendance -. enhances .-> timetable
  reportcards -. enhances .-> attendance
  announcements -. enhances .-> messaging
  admissions -. enhances .-> billing
  assignments -. "calendar.source" .-> calendar
  quizzes -. "calendar.source" .-> calendar
```

Solid arrows: required dependency. Dotted arrows: optional; the link activates only when both modules are enabled, in the spirit of Odoo's `auto_install` link modules.
