CREATE TABLE `plugin_findings` (
	`finding_key` text NOT NULL,
	`kind` text NOT NULL,
	`file` text NOT NULL,
	`line` integer NOT NULL,
	`function` text NOT NULL,
	`input` text NOT NULL,
	`target` text NOT NULL,
	`source_hash` text NOT NULL,
	`plugin` text NOT NULL,
	CONSTRAINT `plugin_findings_pk` PRIMARY KEY(`plugin`, `target`, `finding_key`),
	CONSTRAINT "plugin_findings_kind_check" CHECK("kind" in ('throw', 'property'))
);
--> statement-breakpoint
DROP TABLE `explore_findings`;--> statement-breakpoint
DROP TABLE `explore_runs`;--> statement-breakpoint
DROP TABLE `test_file_properties`;