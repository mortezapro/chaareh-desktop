CREATE TABLE `project_database_connections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`app_id` integer NOT NULL,
	`environment` text NOT NULL,
	`config` text NOT NULL,
	`encrypted_password` text,
	FOREIGN KEY (`app_id`) REFERENCES `apps`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_database_connection_environment` ON `project_database_connections` (`app_id`,`environment`);