CREATE TABLE `event_states` (
	`user_id` text NOT NULL,
	`event_id` text NOT NULL,
	`seen_at` integer,
	`dismissed_at` integer,
	PRIMARY KEY(`user_id`, `event_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `event_states_event_idx` ON `event_states` (`event_id`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`tracked_item_id` text NOT NULL,
	`event_type` text NOT NULL,
	`event_date` integer,
	`title` text NOT NULL,
	`summary` text,
	`source_id` text,
	`source_entity_id` text,
	`source_url` text,
	`raw_hash` text,
	`canonical_hash` text NOT NULL,
	`first_seen_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`last_seen_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`tracked_item_id`) REFERENCES `tracked_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_id`) REFERENCES `item_sources`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `events_tracked_item_idx` ON `events` (`tracked_item_id`);--> statement-breakpoint
CREATE INDEX `events_tracked_item_date_idx` ON `events` (`tracked_item_id`,`event_date`);--> statement-breakpoint
CREATE UNIQUE INDEX `events_canonical_unique` ON `events` (`tracked_item_id`,`canonical_hash`);--> statement-breakpoint
CREATE TABLE `item_identities` (
	`id` text PRIMARY KEY NOT NULL,
	`tracked_item_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_entity_id` text NOT NULL,
	`normalized_name` text NOT NULL,
	`metadata_json` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`tracked_item_id`) REFERENCES `tracked_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_identities_tracked_item_idx` ON `item_identities` (`tracked_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `item_identities_unique` ON `item_identities` (`tracked_item_id`,`provider`,`provider_entity_id`);--> statement-breakpoint
CREATE TABLE `item_snapshots` (
	`tracked_item_id` text PRIMARY KEY NOT NULL,
	`computed_status_json` text NOT NULL,
	`computed_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`tracked_item_id`) REFERENCES `tracked_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `item_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`tracked_item_id` text NOT NULL,
	`kind` text NOT NULL,
	`provider` text,
	`url` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config_json` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`tracked_item_id`) REFERENCES `tracked_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `item_sources_tracked_item_idx` ON `item_sources` (`tracked_item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `item_sources_unique` ON `item_sources` (`tracked_item_id`,`url`);--> statement-breakpoint
CREATE TABLE `tracked_items` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`display_name` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`archived_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `tracked_items_user_idx` ON `tracked_items` (`user_id`);--> statement-breakpoint
CREATE TABLE `user_locations` (
	`user_id` text PRIMARY KEY NOT NULL,
	`city` text NOT NULL,
	`region` text,
	`country` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);