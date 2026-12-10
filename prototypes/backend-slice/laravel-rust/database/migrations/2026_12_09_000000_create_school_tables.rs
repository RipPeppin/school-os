use laravel::db::Transaction;

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    tx.schema()
        .create("schools", |table| {
            table.id();
            table.string("name");
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("people", |table| {
            table.id();
            table.foreign_id("school_id").constrained();
            table.string("name");
            table.string("email").unique();
            table.string("role");
            table.string("password").nullable();
            table.remember_token();
            table.string("provider").nullable();
            table.string("provider_id").nullable();
            table.timestamps();
            table.unique(["provider", "provider_id"]);
        })
        .await?;

    tx.schema()
        .create("sessions", |table| {
            table.string("id").primary();
            table.big_integer("user_id").nullable().index();
            table.string("ip_address").length(45).nullable();
            table.text("user_agent").nullable();
            table.long_text("payload");
            table.timestamp("last_activity").index();
        })
        .await?;

    tx.schema()
        .create("class_sections", |table| {
            table.id();
            table.foreign_id("school_id").constrained();
            table.foreign_id("teacher_id").references("people");
            table.string("name");
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("enrolments", |table| {
            table.id();
            table.foreign_id("school_id").constrained();
            table.foreign_id("class_section_id").constrained();
            table.foreign_id("student_id").references("people");
            table.timestamps();
            table.unique(["class_section_id", "student_id"]);
        })
        .await?;

    tx.schema()
        .create("assignments", |table| {
            table.id();
            table.foreign_id("school_id").constrained();
            table.foreign_id("class_section_id").constrained();
            table.string("title");
            table.integer("max_points");
            table.timestamps();
        })
        .await?;

    tx.schema()
        .create("grades", |table| {
            table.id();
            table.foreign_id("school_id").constrained();
            table.foreign_id("assignment_id").constrained();
            table.foreign_id("student_id").references("people");
            table.integer("score");
            table.timestamps();
            table.unique(["assignment_id", "student_id"]);
        })
        .await?;

    tx.schema()
        .create("notifications", |table| {
            table.id();
            table.foreign_id("school_id").constrained();
            table.foreign_id("person_id").references("people");
            table.string("message");
            table.timestamps();
        })
        .await
}
