CREATE TABLE `job_run_items` (
	`id` text PRIMARY KEY NOT NULL,
	`job_run_id` text NOT NULL,
	`tracked_item_id` text,
	`status` text NOT NULL,
	`elapsed_ms` integer NOT NULL,
	`error` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`job_run_id`) REFERENCES `job_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tracked_item_id`) REFERENCES `tracked_items`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `job_run_items_job_idx` ON `job_run_items` (`job_run_id`);--> statement-breakpoint
CREATE INDEX `job_run_items_tracked_item_idx` ON `job_run_items` (`tracked_item_id`);--> statement-breakpoint
CREATE TABLE `job_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`started_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`finished_at` integer,
	`status` text NOT NULL,
	`summary_json` text,
	`error` text
);
--> statement-breakpoint
CREATE INDEX `job_runs_kind_started_idx` ON `job_runs` (`kind`,`started_at`);