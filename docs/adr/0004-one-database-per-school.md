# One database per school

Each school gets its own PostgreSQL database, both when it hosts school-os itself and on the hosted service. We chose this over one shared database with a school ID on every row because one school's data then can never leak into another's, and exporting, deleting or restoring a school is one database. A self-hosted school also runs exactly what the hosted service runs. Files such as photos and attachments go in S3-compatible storage, not the database.

## Consequences

- The hosted service runs many databases, so migrations, backups and monitoring must loop over schools.
- Anything shared across schools (the list of schools, billing for the hosted service) lives in a separate control database, never in a school's database.
