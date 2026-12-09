---
name: yogourt-migration
description: Create a database migration in a Yogourt project (github.com/goyourt/yogourt) - new table, column, index or constraint. Write the SQL explicitly through gorm instead of migrating the model. Use whenever the user asks for a migration in a project that depends on goyourt/yogourt.
---

# Yogourt migration

## Absolute rule

Never migrate the model itself:

- no `db.AutoMigrate(...)`;
- no `db.Migrator().CreateTable(&Model{})`, `DropTable(&Model{})`, `AddColumn(...)`, `CreateIndex(...)` on a model;
- no new entry in the project's models registry (the map read by `cmd/migrate`).

Write every statement in SQL, run through gorm with `db.Exec(...)`: `CREATE TABLE` with its columns and constraints, `CREATE INDEX`, `ALTER TABLE ... ADD COLUMN`, and so on. `Down` holds the reverse statements (`DROP TABLE`, `DROP INDEX`, `ALTER TABLE ... DROP COLUMN`), in reverse order.

A migration file (`migrations/<YYYYMMDDHHmm>.go`) holds only its `Up<ts>` and `Down<ts>` functions, and they hold only SQL. Never define any other function in a migration file (no helper, no shared code, not even "just once"): it is forbidden. Code shared by migrations lives in its own non-migration file of the package, such as `migrations/statements.go`.

## Steps

1. **Create the migration file** with `yogourt make-migration` (or `yogourt-cli make-migration`) from the project root. It writes `migrations/<YYYYMMDDHHmm>.go` with empty `Up<ts>` / `Down<ts>` functions and registers them in the `Up` / `Down` maps of `migrations/migrate.go`.
   The command connects to the database first (to create the `migrations` table). If no database is reachable, do by hand exactly what it does: create `migrations/<ts>.go` (timestamp format `200601021504`, current time) with `func Up<ts>(db *gorm.DB)` and `func Down<ts>(db *gorm.DB)`, and add `"<ts>": Up<ts>` / `"<ts>": Down<ts>` to the two maps in `migrations/migrate.go`. Say so to the user.

2. **Get the exact SQL of the model** so the table matches what gorm expects (column types, `interfaces.Base` columns, constraint and index names). Generate it with a dry run, without a database, from a throwaway `main` package inside the module (delete it afterwards):

   ```go
   db, _ := gorm.Open(postgres.New(postgres.Config{DSN: "host=127.0.0.1 port=1"}),
       &gorm.Config{DryRun: true, DisableAutomaticPing: true, Logger: logger.Default.LogMode(logger.Info)})
   db.Migrator().CreateTable(&models.MyModel{})
   ```

   The logged statements are the SQL to copy. For a new column or index on an existing table, write the `ALTER TABLE` / `CREATE INDEX` by hand, following the same naming (`fk_<table>_<relation>`, `uni_<table>_<column>`, `idx_<table>_<column>`).

3. **Write `Up` and `Down`.** Migration functions return no error and Yogourt records a migration as executed as soon as the function returns: run the statements in one transaction and `panic` on failure.

   The migration file, `migrations/202612071608.go`, contains nothing but SQL passed to the helper:

   ```go
   func Up202612071608(db *gorm.DB) {
       runMigrationStatements(db,
           `CREATE TABLE "things" (...)`,
           `CREATE INDEX "idx_things_deleted_at" ON "things" ("deleted_at")`,
       )
   }

   func Down202612071608(db *gorm.DB) {
       runMigrationStatements(db, `DROP TABLE "things"`)
   }
   ```

   The helper lives in `migrations/statements.go`, never in a migration file:

   ```go
   func runMigrationStatements(db *gorm.DB, statements ...string) {
       err := db.Transaction(func(tx *gorm.DB) error {
           for _, statement := range statements {
               if err := tx.Exec(statement).Error; err != nil {
                   return err
               }
           }
           return nil
       })
       if err != nil {
           panic(err)
       }
   }
   ```

   `runMigrationStatements` belongs to the `migrations` package (package `main`). If `migrations/statements.go` does not exist yet, create it with the helper; if the helper is found inside a migration file, move it to `migrations/statements.go`.

4. **Keep the model in sync.** The gorm tags of the model (types, `not null`, `index:...`, `constraint:...`) must describe the same schema as the SQL, so the dry run of step 2 stays the source to compare against.

5. **Check** with `go vet ./migrations` and the model's tests. Running the migration needs the database (`yogourt migrate`, or the project's own migration command): if it is not available, tell the user the migration was never run.
