CREATE TABLE `project_database_migrations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`app_id` integer NOT NULL,
	`target` text NOT NULL,
	`checksum` text NOT NULL,
	`state` text NOT NULL,
	FOREIGN KEY (`app_id`) REFERENCES `apps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_database_migration_checksum` ON `project_database_migrations` (`app_id`,`target`,`checksum`);