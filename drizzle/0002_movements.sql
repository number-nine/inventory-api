CREATE TABLE `movement_lines` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`movement_id` integer NOT NULL,
	`product_id` integer NOT NULL,
	`quantity` integer NOT NULL,
	FOREIGN KEY (`movement_id`) REFERENCES `movements`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "movement_lines_quantity_positive" CHECK("movement_lines"."quantity" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `movement_lines_movement_product_unique` ON `movement_lines` (`movement_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `movement_lines_product_index` ON `movement_lines` (`product_id`);--> statement-breakpoint
CREATE TABLE `movements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`recorded_by` integer NOT NULL,
	`recorded_at` integer NOT NULL,
	`comment` text,
	FOREIGN KEY (`recorded_by`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
