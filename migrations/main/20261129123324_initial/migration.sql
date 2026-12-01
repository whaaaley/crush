CREATE TABLE `candidate_edits` (
	`id` integer PRIMARY KEY,
	`candidate` integer NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	CONSTRAINT `fk_candidate_edits_candidate_candidates_id_fk` FOREIGN KEY (`candidate`) REFERENCES `candidates`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `candidates` (
	`id` integer PRIMARY KEY,
	`site` integer NOT NULL,
	`point` integer NOT NULL,
	`forced` text NOT NULL,
	`start_at` integer NOT NULL,
	CONSTRAINT `fk_candidates_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE,
	CONSTRAINT "candidates_forced_check" CHECK("forced" in ('true', 'false', 'once'))
);
--> statement-breakpoint
CREATE TABLE `entries` (
	`test` integer NOT NULL,
	`unit` text NOT NULL,
	CONSTRAINT `entries_pk` PRIMARY KEY(`test`, `unit`),
	CONSTRAINT `fk_entries_test_test_runs_id_fk` FOREIGN KEY (`test`) REFERENCES `test_runs`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `explore_findings` (
	`finding_key` text NOT NULL,
	`kind` text NOT NULL,
	`file` text NOT NULL,
	`line` integer NOT NULL,
	`function` text NOT NULL,
	`input` text NOT NULL,
	`target` text NOT NULL,
	`source_hash` text NOT NULL,
	CONSTRAINT `explore_findings_pk` PRIMARY KEY(`target`, `finding_key`),
	CONSTRAINT "explore_findings_kind_check" CHECK("kind" in ('throw', 'property'))
);
--> statement-breakpoint
CREATE TABLE `explore_runs` (
	`target_key` text PRIMARY KEY,
	`ms` integer NOT NULL,
	`explored_at` integer NOT NULL,
	`stopped` text
);
--> statement-breakpoint
CREATE TABLE `export_call_steps` (
	`call` integer NOT NULL,
	`step` integer NOT NULL,
	`site` integer NOT NULL,
	`side` text NOT NULL,
	`passes` integer NOT NULL,
	CONSTRAINT `export_call_steps_pk` PRIMARY KEY(`call`, `step`),
	CONSTRAINT `fk_export_call_steps_call_export_calls_id_fk` FOREIGN KEY (`call`) REFERENCES `export_calls`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_export_call_steps_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE,
	CONSTRAINT "export_call_steps_side_check" CHECK("side" in ('true', 'false'))
);
--> statement-breakpoint
CREATE TABLE `export_calls` (
	`id` integer PRIMARY KEY,
	`test_file` integer NOT NULL,
	`position` integer NOT NULL,
	`export_key` text NOT NULL,
	`test_key` text NOT NULL,
	`parent` integer,
	`depth` integer NOT NULL,
	`args` text NOT NULL,
	`outcome` text NOT NULL,
	`result` text NOT NULL,
	`thrown_at` text,
	`is_path_cut` integer NOT NULL,
	CONSTRAINT `fk_export_calls_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_export_calls_parent_export_calls_id_fk` FOREIGN KEY (`parent`) REFERENCES `export_calls`(`id`) ON DELETE CASCADE,
	CONSTRAINT "export_calls_outcome_check" CHECK("outcome" in ('returned', 'threw', 'promised'))
);
--> statement-breakpoint
CREATE TABLE `hits` (
	`test` integer NOT NULL,
	`site` integer NOT NULL,
	`side` text NOT NULL,
	CONSTRAINT `hits_pk` PRIMARY KEY(`test`, `site`, `side`),
	CONSTRAINT `fk_hits_test_test_runs_id_fk` FOREIGN KEY (`test`) REFERENCES `test_runs`(`id`) ON DELETE CASCADE,
	CONSTRAINT "hits_side_check" CHECK("side" in ('true', 'false', 'repeat', 'case', 'default', 'absent', 'present', 'reached'))
);
--> statement-breakpoint
CREATE TABLE `hold_tests` (
	`id` integer PRIMARY KEY,
	`site` integer NOT NULL,
	`test_key` text NOT NULL,
	CONSTRAINT `fk_hold_tests_site_holds_site_fk` FOREIGN KEY (`site`) REFERENCES `holds`(`site`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `holds` (
	`site` integer PRIMARY KEY,
	`basis_hash` text NOT NULL,
	CONSTRAINT `fk_holds_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `judged_state` (
	`hash` text PRIMARY KEY,
	`is_recorded` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `merge_basis` (
	`hash` text PRIMARY KEY
);
--> statement-breakpoint
CREATE TABLE `meta` (
	`version` text PRIMARY KEY,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `part_assignees` (
	`test_file` integer NOT NULL,
	`source` text NOT NULL,
	`assignee` text NOT NULL,
	CONSTRAINT `part_assignees_pk` PRIMARY KEY(`test_file`, `source`),
	CONSTRAINT `fk_part_assignees_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `passes_ended` (
	`pass` text NOT NULL,
	`shard` integer NOT NULL,
	`failure` text,
	CONSTRAINT `passes_ended_pk` PRIMARY KEY(`pass`, `shard`),
	CONSTRAINT "passes_ended_pass_check" CHECK("pass" in ('plan', 'judge', 'parts', 'merge', 'verify'))
);
--> statement-breakpoint
CREATE TABLE `plan_codes` (
	`path` text PRIMARY KEY,
	`plan_key` text NOT NULL,
	`hash` text NOT NULL,
	`code` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `plan_crush_dedents` (
	`id` integer PRIMARY KEY,
	`crush` integer NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`width` integer NOT NULL,
	CONSTRAINT `fk_plan_crush_dedents_crush_plan_crushes_id_fk` FOREIGN KEY (`crush`) REFERENCES `plan_crushes`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `plan_crush_edits` (
	`id` integer PRIMARY KEY,
	`crush` integer NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`replacement` text NOT NULL,
	CONSTRAINT `fk_plan_crush_edits_crush_plan_crushes_id_fk` FOREIGN KEY (`crush`) REFERENCES `plan_crushes`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `plan_crushes` (
	`id` integer PRIMARY KEY,
	`source` integer NOT NULL,
	`site` integer NOT NULL,
	`crush` text NOT NULL,
	`decision` text NOT NULL,
	`side` text NOT NULL,
	`point` integer NOT NULL,
	`start_at` integer NOT NULL,
	`end_at` integer NOT NULL,
	`forced` text NOT NULL,
	`skips` integer NOT NULL,
	`forced_effect` text,
	`owner` text NOT NULL,
	`code` text NOT NULL,
	`line` integer NOT NULL,
	CONSTRAINT `fk_plan_crushes_source_sources_id_fk` FOREIGN KEY (`source`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_plan_crushes_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`),
	CONSTRAINT "plan_crushes_crush_check" CHECK("crush" in ('force-fork', 'loop-once', 'drop-operand', 'switch-case', 'default-value', 'optional-chain', 'callback')),
	CONSTRAINT "plan_crushes_side_check" CHECK("side" in ('true', 'false', 'repeat', 'case', 'default', 'absent', 'present', 'reached')),
	CONSTRAINT "plan_crushes_forced_check" CHECK("forced" in ('true', 'false', 'once'))
);
--> statement-breakpoint
CREATE TABLE `plan_points` (
	`id` integer PRIMARY KEY,
	`source` integer NOT NULL,
	`site` integer NOT NULL,
	`counter` integer NOT NULL,
	`decision` text NOT NULL,
	`kind` text NOT NULL,
	CONSTRAINT `fk_plan_points_source_sources_id_fk` FOREIGN KEY (`source`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_plan_points_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`),
	CONSTRAINT "plan_points_kind_check" CHECK("kind" in ('if', 'ternary', 'while', 'doWhile', 'for', 'operand', 'callback', 'short', 'logicalAssign', 'optional', 'valueDefault', 'case', 'switchDefault', 'forOf', 'forIn', 'forAwait', 'iterate', 'iteratorClose', 'mayThrow', 'catch', 'finallyOverride', 'coerce', 'notFound', 'oddResult', 'await', 'yield', 'dispatch', 'nonNull', 'privateBrand', 'dispose', 'destructure', 'classHeritage', 'superCall'))
);
--> statement-breakpoint
CREATE TABLE `plan_switches` (
	`id` integer PRIMARY KEY,
	`source` integer NOT NULL,
	`site` integer NOT NULL,
	`counter` integer NOT NULL,
	`mutator` text NOT NULL,
	`owner` text NOT NULL,
	`code` text NOT NULL,
	`replacement` text NOT NULL,
	`start_at` integer NOT NULL,
	`line` integer NOT NULL,
	CONSTRAINT `fk_plan_switches_source_sources_id_fk` FOREIGN KEY (`source`) REFERENCES `sources`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_plan_switches_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`),
	CONSTRAINT "plan_switches_mutator_check" CHECK("mutator" in ('ArithmeticOperator', 'ArrayDeclaration', 'ArrowFunction', 'AssignmentOperator', 'BlockStatement', 'BooleanLiteral', 'ConditionalExpression', 'EqualityOperator', 'MethodExpression', 'ObjectLiteral', 'Regex', 'StringLiteral', 'UnaryOperator', 'UpdateOperator', 'AwaitExpression', 'Coercion', 'Disposal', 'EmptyDestructuring', 'MissingLookup', 'OddNumber', 'PrivateBrand', 'ShortIteration', 'SwitchDefault', 'ThrownCall', 'UnboundCall', 'YieldValue', 'NumberLiteral', 'BitwiseOperator', 'EmptyReturn', 'PlainAssignment', 'PowerOperator', 'LoopExit', 'NestedCondition', 'Outcome', 'SyncIteration', 'OperandDeletion', 'Plugin'))
);
--> statement-breakpoint
CREATE TABLE `plan_tests` (
	`path` text PRIMARY KEY,
	`hash` text NOT NULL,
	`metadata_hash` text
);
--> statement-breakpoint
CREATE TABLE `plan_units` (
	`counter` integer PRIMARY KEY,
	`path` text NOT NULL,
	`name` text NOT NULL,
	`hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reach_edges` (
	`from_key` text NOT NULL,
	`to_key` text NOT NULL,
	CONSTRAINT `reach_edges_pk` PRIMARY KEY(`from_key`, `to_key`),
	CONSTRAINT `fk_reach_edges_from_key_reach_nodes_node_key_fk` FOREIGN KEY (`from_key`) REFERENCES `reach_nodes`(`node_key`) ON DELETE CASCADE,
	CONSTRAINT `fk_reach_edges_to_key_reach_nodes_node_key_fk` FOREIGN KEY (`to_key`) REFERENCES `reach_nodes`(`node_key`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `reach_nodes` (
	`node_key` text PRIMARY KEY,
	`file` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`line` integer NOT NULL,
	`parsed` integer NOT NULL,
	`ask` text NOT NULL,
	`alongside` text NOT NULL,
	`only_tests` text NOT NULL,
	`shared_tests` text NOT NULL,
	`unnamed_tests` text NOT NULL,
	`pattern_tests` text NOT NULL,
	CONSTRAINT "reach_nodes_kind_check" CHECK("kind" in ('file', 'export', 'binding', 'function')),
	CONSTRAINT "reach_nodes_ask_check" CHECK("ask" in ('none', 'remove', 'unexport', 'test', 'tests'))
);
--> statement-breakpoint
CREATE TABLE `read_sequences` (
	`test_file` text NOT NULL,
	`generation` integer NOT NULL,
	`position` integer NOT NULL,
	`unit` text NOT NULL,
	CONSTRAINT `read_sequences_pk` PRIMARY KEY(`test_file`, `generation`, `position`)
);
--> statement-breakpoint
CREATE TABLE `side_passes` (
	`test_file` integer NOT NULL,
	`site` integer NOT NULL,
	`side` text NOT NULL,
	`passes` integer NOT NULL,
	CONSTRAINT `side_passes_pk` PRIMARY KEY(`test_file`, `site`, `side`),
	CONSTRAINT `fk_side_passes_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_side_passes_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE,
	CONSTRAINT "side_passes_side_check" CHECK("side" in ('true', 'false'))
);
--> statement-breakpoint
CREATE TABLE `site_verdicts` (
	`site` integer PRIMARY KEY,
	`status` text NOT NULL,
	`catcher_key` text,
	`backup_key` text,
	`reruns` integer NOT NULL,
	`basis_hash` text NOT NULL,
	`owner_file` text,
	`read_units` text NOT NULL,
	`reads_hash` text NOT NULL,
	`is_reused` integer NOT NULL,
	`is_backup_searched` integer NOT NULL,
	CONSTRAINT `fk_site_verdicts_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE,
	CONSTRAINT "site_verdicts_status_check" CHECK("status" in ('caught', 'survived', 'unjudged', 'unreached'))
);
--> statement-breakpoint
CREATE TABLE `sites` (
	`id` integer PRIMARY KEY,
	`site_key` text NOT NULL UNIQUE
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` integer PRIMARY KEY,
	`path` text NOT NULL UNIQUE,
	`hash` text NOT NULL,
	`excluded` integer NOT NULL,
	`overlap` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `test_file_changed` (
	`test_file` integer NOT NULL,
	`path` text NOT NULL,
	CONSTRAINT `test_file_changed_pk` PRIMARY KEY(`test_file`, `path`),
	CONSTRAINT `fk_test_file_changed_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `test_file_outside` (
	`test_file` integer NOT NULL,
	`path` text NOT NULL,
	CONSTRAINT `test_file_outside_pk` PRIMARY KEY(`test_file`, `path`),
	CONSTRAINT `fk_test_file_outside_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `test_file_properties` (
	`test_file` integer NOT NULL,
	`name` text NOT NULL,
	CONSTRAINT `test_file_properties_pk` PRIMARY KEY(`test_file`, `name`),
	CONSTRAINT `fk_test_file_properties_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `test_file_reads` (
	`test_file` integer NOT NULL,
	`path` text NOT NULL,
	`hash` text NOT NULL,
	CONSTRAINT `test_file_reads_pk` PRIMARY KEY(`test_file`, `path`),
	CONSTRAINT `fk_test_file_reads_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `test_files` (
	`id` integer PRIMARY KEY,
	`path` text NOT NULL UNIQUE,
	`hash` text NOT NULL,
	`reused` integer NOT NULL,
	`failure` text,
	`justifications` text
);
--> statement-breakpoint
CREATE TABLE `test_runs` (
	`id` integer PRIMARY KEY,
	`test_file` integer NOT NULL,
	`test_key` text NOT NULL UNIQUE,
	`name` text,
	`passed` integer NOT NULL,
	`failure` text,
	`steps` integer NOT NULL,
	`stated_steps` integer,
	`steps_reason` text,
	`is_steady` integer NOT NULL,
	`ticks` integer NOT NULL,
	`ns` integer NOT NULL,
	`answers` text,
	`keeps` text,
	`rerun_failed` integer NOT NULL,
	CONSTRAINT `fk_test_runs_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `verdicts` (
	`test_file` integer NOT NULL,
	`site` integer NOT NULL,
	`status` text NOT NULL,
	`catcher` integer,
	`backup` integer,
	`reruns` integer NOT NULL,
	`basis_hash` text NOT NULL,
	`read_hash` text,
	`read_generation` integer NOT NULL,
	`read_count` integer NOT NULL,
	`is_reused` integer NOT NULL,
	`deferred_to` text,
	CONSTRAINT `verdicts_pk` PRIMARY KEY(`test_file`, `site`),
	CONSTRAINT `fk_verdicts_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_verdicts_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_verdicts_catcher_test_runs_id_fk` FOREIGN KEY (`catcher`) REFERENCES `test_runs`(`id`),
	CONSTRAINT `fk_verdicts_backup_test_runs_id_fk` FOREIGN KEY (`backup`) REFERENCES `test_runs`(`id`),
	CONSTRAINT "verdicts_status_check" CHECK("status" in ('caught', 'survived', 'unjudged', 'unreached'))
);
--> statement-breakpoint
CREATE TABLE `verified_drop_tests` (
	`id` integer PRIMARY KEY,
	`dropped` integer NOT NULL,
	`test` integer NOT NULL,
	CONSTRAINT `fk_verified_drop_tests_dropped_verified_drops_id_fk` FOREIGN KEY (`dropped`) REFERENCES `verified_drops`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_verified_drop_tests_test_test_runs_id_fk` FOREIGN KEY (`test`) REFERENCES `test_runs`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `verified_drops` (
	`id` integer PRIMARY KEY,
	`test_file` integer NOT NULL,
	`site` integer NOT NULL,
	CONSTRAINT `fk_verified_drops_test_file_verified_files_test_file_fk` FOREIGN KEY (`test_file`) REFERENCES `verified_files`(`test_file`) ON DELETE CASCADE,
	CONSTRAINT `fk_verified_drops_site_sites_id_fk` FOREIGN KEY (`site`) REFERENCES `sites`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `verified_files` (
	`test_file` integer PRIMARY KEY,
	`candidates_hash` text NOT NULL,
	CONSTRAINT `fk_verified_files_test_file_test_files_id_fk` FOREIGN KEY (`test_file`) REFERENCES `test_files`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `working` (
	`name` text PRIMARY KEY
);
--> statement-breakpoint
CREATE INDEX `candidate_edits_candidate_idx` ON `candidate_edits` (`candidate`);--> statement-breakpoint
CREATE UNIQUE INDEX `candidates_site_unique` ON `candidates` (`site`);--> statement-breakpoint
CREATE INDEX `export_call_steps_site_idx` ON `export_call_steps` (`site`);--> statement-breakpoint
CREATE UNIQUE INDEX `export_calls_test_file_position_unique` ON `export_calls` (`test_file`,`position`);--> statement-breakpoint
CREATE INDEX `export_calls_export_key_idx` ON `export_calls` (`export_key`);--> statement-breakpoint
CREATE INDEX `export_calls_parent_idx` ON `export_calls` (`parent`);--> statement-breakpoint
CREATE INDEX `hold_tests_site_idx` ON `hold_tests` (`site`);--> statement-breakpoint
CREATE INDEX `plan_crush_dedents_crush_idx` ON `plan_crush_dedents` (`crush`);--> statement-breakpoint
CREATE INDEX `plan_crush_edits_crush_idx` ON `plan_crush_edits` (`crush`);--> statement-breakpoint
CREATE INDEX `plan_crushes_source_idx` ON `plan_crushes` (`source`);--> statement-breakpoint
CREATE UNIQUE INDEX `plan_crushes_site_unique` ON `plan_crushes` (`site`);--> statement-breakpoint
CREATE UNIQUE INDEX `plan_points_source_counter_unique` ON `plan_points` (`source`,`counter`);--> statement-breakpoint
CREATE INDEX `plan_points_site_idx` ON `plan_points` (`site`);--> statement-breakpoint
CREATE INDEX `plan_switches_source_idx` ON `plan_switches` (`source`);--> statement-breakpoint
CREATE UNIQUE INDEX `plan_switches_site_unique` ON `plan_switches` (`site`);--> statement-breakpoint
CREATE INDEX `reach_edges_to_key_idx` ON `reach_edges` (`to_key`);--> statement-breakpoint
CREATE INDEX `side_passes_site_idx` ON `side_passes` (`site`);--> statement-breakpoint
CREATE INDEX `test_runs_test_file_idx` ON `test_runs` (`test_file`);--> statement-breakpoint
CREATE INDEX `verdicts_site_idx` ON `verdicts` (`site`);--> statement-breakpoint
CREATE INDEX `verdicts_catcher_idx` ON `verdicts` (`catcher`);--> statement-breakpoint
CREATE INDEX `verdicts_backup_idx` ON `verdicts` (`backup`);--> statement-breakpoint
CREATE INDEX `verified_drop_tests_dropped_idx` ON `verified_drop_tests` (`dropped`);--> statement-breakpoint
CREATE INDEX `verified_drop_tests_test_idx` ON `verified_drop_tests` (`test`);--> statement-breakpoint
CREATE INDEX `verified_drops_test_file_idx` ON `verified_drops` (`test_file`);--> statement-breakpoint
CREATE INDEX `verified_drops_site_idx` ON `verified_drops` (`site`);