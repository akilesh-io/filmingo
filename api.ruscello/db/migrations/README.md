# Migrations

Add a file named `<number>_<name>.sql`, numbered after the last one (for example `001_create_rooms.sql`, then `002_add_room_owner.sql`). It is applied automatically the next time the server starts, inside a transaction.

Never edit a migration that has already run. To change the schema, add a new one.
