CREATE TABLE `project_database_test_sessions` (
	`app_id` integer PRIMARY KEY NOT NULL,
	`encrypted_snapshot` text NOT NULL,
	`temporary_directory` text,
	FOREIGN KEY (`app_id`) REFERENCES `apps`(`id`) ON UPDATE no action ON DELETE cascade
);
