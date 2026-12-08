-- LOCAL ONLY. Derived from /tmp/swahili-public-schema.sql (SHA-256 a43185ab43d5648c02fb248454a31033e85020bb27d0cf1e9bec100a376782b5).

-- Empty historical core schema. Never add this file to supabase/migrations or apply remotely.


CREATE OR REPLACE FUNCTION "public"."set_updated_at"() RETURNS "trigger"
    LANGUAGE "plpgsql"
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;

CREATE TABLE IF NOT EXISTS "public"."ai_card_enrichment" (
    "owner_key" "text" NOT NULL,
    "card_id" "uuid" NOT NULL,
    "type" "text" NOT NULL,
    "pos" "text" DEFAULT 'unknown'::"text" NOT NULL,
    "noun_class" "text",
    "singular" "text",
    "plural" "text",
    "examples" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "mnemonic" "text",
    "notes" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."ai_card_mastery" (
    "owner_key" "text" NOT NULL,
    "card_id" "uuid" NOT NULL,
    "seen_count" integer DEFAULT 0 NOT NULL,
    "correct_count" integer DEFAULT 0 NOT NULL,
    "wrong_count" integer DEFAULT 0 NOT NULL,
    "avg_score" double precision DEFAULT 0 NOT NULL,
    "streak" integer DEFAULT 0 NOT NULL,
    "last_seen_at" timestamp with time zone,
    "last_task_type" "text",
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."cards" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_key" "text" NOT NULL,
    "german_text" "text" NOT NULL,
    "swahili_text" "text" NOT NULL,
    "image_path" "text",
    "created_at" timestamp with time zone DEFAULT "now"(),
    "updated_at" timestamp with time zone DEFAULT "now"(),
    "audio_path" "text",
    "type" "text" DEFAULT 'vocab'::"text" NOT NULL,
    "german_example" "text",
    "swahili_example" "text"
);

CREATE TABLE IF NOT EXISTS "public"."groups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_key" "text" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "color" "text",
    "sort_order" integer,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "type_scope" "text" DEFAULT 'vocab'::"text" NOT NULL,
    CONSTRAINT "groups_type_scope_check" CHECK (("type_scope" = ANY (ARRAY['vocab'::"text", 'sentence'::"text"])))
);

CREATE TABLE IF NOT EXISTS "public"."card_groups" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_key" "text" NOT NULL,
    "card_id" "uuid" NOT NULL,
    "group_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."card_notes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_key" "uuid" NOT NULL,
    "card_id" "uuid" NOT NULL,
    "main_notes" "text" DEFAULT ''::"text" NOT NULL,
    "memory_hint" "text" DEFAULT ''::"text" NOT NULL,
    "example_sentence" "text" DEFAULT ''::"text" NOT NULL,
    "confusion_note" "text" DEFAULT ''::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."card_progress" (
    "card_id" "uuid" NOT NULL,
    "owner_key" "text" NOT NULL,
    "level" integer DEFAULT 0 NOT NULL,
    "due_date" "date" DEFAULT CURRENT_DATE NOT NULL,
    "last_seen_at" timestamp with time zone,
    "updated_at" timestamp with time zone DEFAULT "now"()
);

CREATE TABLE IF NOT EXISTS "public"."learn_last_missed" (
    "owner_key" "uuid" NOT NULL,
    "card_id" "uuid" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL
);

CREATE TABLE IF NOT EXISTS "public"."learn_sessions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_key" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "mode" "text" NOT NULL,
    "total_count" integer DEFAULT 0 NOT NULL,
    "correct_count" integer DEFAULT 0 NOT NULL,
    "wrong_card_ids" "text"[] DEFAULT '{}'::"text"[] NOT NULL,
    "wrong_count" integer GENERATED ALWAYS AS (COALESCE("cardinality"("wrong_card_ids"), 0)) STORED
);

ALTER TABLE ONLY "public"."ai_card_enrichment"
    ADD CONSTRAINT "ai_card_enrichment_owner_card_unique" UNIQUE ("owner_key", "card_id");

ALTER TABLE ONLY "public"."ai_card_mastery"
    ADD CONSTRAINT "ai_card_mastery_owner_key_card_id_key" UNIQUE ("owner_key", "card_id");

ALTER TABLE ONLY "public"."cards"
    ADD CONSTRAINT "cards_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."groups"
    ADD CONSTRAINT "groups_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."card_groups"
    ADD CONSTRAINT "card_groups_owner_key_card_id_group_id_key" UNIQUE ("owner_key", "card_id", "group_id");

ALTER TABLE ONLY "public"."card_groups"
    ADD CONSTRAINT "card_groups_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."card_groups"
    ADD CONSTRAINT "card_groups_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."card_groups"
    ADD CONSTRAINT "card_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."card_notes"
    ADD CONSTRAINT "card_notes_owner_card_unique" UNIQUE ("owner_key", "card_id");

ALTER TABLE ONLY "public"."card_notes"
    ADD CONSTRAINT "card_notes_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."card_notes"
    ADD CONSTRAINT "card_notes_card_fkey" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."card_notes"
    ADD CONSTRAINT "card_notes_owner_fkey" FOREIGN KEY ("owner_key") REFERENCES "auth"."users"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."card_progress"
    ADD CONSTRAINT "card_progress_owner_key_card_id_unique" UNIQUE ("owner_key", "card_id");

ALTER TABLE ONLY "public"."card_progress"
    ADD CONSTRAINT "card_progress_pkey" PRIMARY KEY ("card_id");

ALTER TABLE ONLY "public"."card_progress"
    ADD CONSTRAINT "card_progress_card_id_fkey" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."learn_last_missed"
    ADD CONSTRAINT "learn_last_missed_pkey" PRIMARY KEY ("owner_key", "card_id");

ALTER TABLE ONLY "public"."learn_last_missed"
    ADD CONSTRAINT "learn_last_missed_card_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."learn_sessions"
    ADD CONSTRAINT "learn_sessions_pkey" PRIMARY KEY ("id");

CREATE INDEX "ai_card_enrichment_card_idx" ON "public"."ai_card_enrichment" USING "btree" ("card_id");

CREATE INDEX "ai_card_enrichment_owner_idx" ON "public"."ai_card_enrichment" USING "btree" ("owner_key");

CREATE INDEX "card_notes_card_idx" ON "public"."card_notes" USING "btree" ("card_id");

CREATE INDEX "card_notes_owner_idx" ON "public"."card_notes" USING "btree" ("owner_key");

CREATE INDEX "groups_owner_type_scope_idx" ON "public"."groups" USING "btree" ("owner_key", "type_scope");

CREATE INDEX "idx_ai_card_mastery_owner_updated" ON "public"."ai_card_mastery" USING "btree" ("owner_key", "updated_at" DESC);

CREATE INDEX "idx_card_groups_owner_card" ON "public"."card_groups" USING "btree" ("owner_key", "card_id");

CREATE INDEX "idx_card_groups_owner_group" ON "public"."card_groups" USING "btree" ("owner_key", "group_id");

CREATE INDEX "idx_cards_owner" ON "public"."cards" USING "btree" ("owner_key");

CREATE INDEX "idx_groups_owner_key" ON "public"."groups" USING "btree" ("owner_key");

CREATE UNIQUE INDEX "idx_groups_owner_name" ON "public"."groups" USING "btree" ("owner_key", "name");

CREATE INDEX "idx_learn_last_missed_owner_updated" ON "public"."learn_last_missed" USING "btree" ("owner_key", "updated_at" DESC);

CREATE INDEX "idx_progress_owner_due" ON "public"."card_progress" USING "btree" ("owner_key", "due_date");

CREATE INDEX "learn_sessions_owner_created_idx" ON "public"."learn_sessions" USING "btree" ("owner_key", "created_at" DESC);

CREATE UNIQUE INDEX "ux_cards_owner_de_sw_type" ON "public"."cards" USING "btree" ("owner_key", "lower"(TRIM(BOTH FROM "german_text")), "lower"(TRIM(BOTH FROM "swahili_text")), "type");

CREATE OR REPLACE TRIGGER "trg_learn_last_missed_updated_at" BEFORE UPDATE ON "public"."learn_last_missed" FOR EACH ROW EXECUTE FUNCTION "public"."set_updated_at"();

ALTER TABLE "public"."ai_card_enrichment" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."ai_card_mastery" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."cards" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."groups" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."card_groups" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."card_notes" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."card_progress" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."learn_last_missed" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "public"."learn_sessions" ENABLE ROW LEVEL SECURITY;

CREATE POLICY "owner_delete" ON "public"."ai_card_enrichment" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_delete" ON "public"."ai_card_mastery" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_delete" ON "public"."card_groups" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_delete" ON "public"."card_notes" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT "auth"."uid"() AS "uid")));

CREATE POLICY "owner_delete" ON "public"."card_progress" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_delete" ON "public"."cards" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_delete" ON "public"."groups" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_delete" ON "public"."learn_last_missed" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT "auth"."uid"() AS "uid")));

CREATE POLICY "owner_delete" ON "public"."learn_sessions" FOR DELETE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_insert" ON "public"."ai_card_enrichment" FOR INSERT TO "authenticated" WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "ai_card_enrichment"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_insert" ON "public"."ai_card_mastery" FOR INSERT TO "authenticated" WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "ai_card_mastery"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_insert" ON "public"."card_groups" FOR INSERT TO "authenticated" WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "card_groups"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))))) AND (EXISTS ( SELECT 1
   FROM "public"."groups" "g"
  WHERE (("g"."id" = "card_groups"."group_id") AND ("g"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_insert" ON "public"."card_notes" FOR INSERT TO "authenticated" WITH CHECK ((("owner_key" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "card_notes"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_insert" ON "public"."card_progress" FOR INSERT TO "authenticated" WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "card_progress"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_insert" ON "public"."cards" FOR INSERT TO "authenticated" WITH CHECK (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_insert" ON "public"."groups" FOR INSERT TO "authenticated" WITH CHECK (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_insert" ON "public"."learn_last_missed" FOR INSERT TO "authenticated" WITH CHECK ((("owner_key" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "learn_last_missed"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_insert" ON "public"."learn_sessions" FOR INSERT TO "authenticated" WITH CHECK (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."ai_card_enrichment" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."ai_card_mastery" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."card_groups" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."card_notes" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT "auth"."uid"() AS "uid")));

CREATE POLICY "owner_select" ON "public"."card_progress" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."cards" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."groups" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_select" ON "public"."learn_last_missed" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT "auth"."uid"() AS "uid")));

CREATE POLICY "owner_select" ON "public"."learn_sessions" FOR SELECT TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_update" ON "public"."ai_card_enrichment" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "ai_card_enrichment"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_update" ON "public"."ai_card_mastery" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "ai_card_mastery"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_update" ON "public"."card_groups" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "card_groups"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))))) AND (EXISTS ( SELECT 1
   FROM "public"."groups" "g"
  WHERE (("g"."id" = "card_groups"."group_id") AND ("g"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_update" ON "public"."card_notes" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK ((("owner_key" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "card_notes"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_update" ON "public"."card_progress" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK ((("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "card_progress"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_update" ON "public"."cards" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_update" ON "public"."groups" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

CREATE POLICY "owner_update" ON "public"."learn_last_missed" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT "auth"."uid"() AS "uid"))) WITH CHECK ((("owner_key" = ( SELECT "auth"."uid"() AS "uid")) AND (EXISTS ( SELECT 1
   FROM "public"."cards" "c"
  WHERE (("c"."id" = "learn_last_missed"."card_id") AND ("c"."owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")))))));

CREATE POLICY "owner_update" ON "public"."learn_sessions" FOR UPDATE TO "authenticated" USING (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid"))) WITH CHECK (("owner_key" = ( SELECT ("auth"."uid"())::"text" AS "uid")));

REVOKE ALL ON TABLE "public"."ai_card_enrichment" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."ai_card_enrichment" TO authenticated;

GRANT ALL ON TABLE "public"."ai_card_enrichment" TO service_role;

REVOKE ALL ON TABLE "public"."ai_card_mastery" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."ai_card_mastery" TO authenticated;

GRANT ALL ON TABLE "public"."ai_card_mastery" TO service_role;

REVOKE ALL ON TABLE "public"."cards" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."cards" TO authenticated;

GRANT ALL ON TABLE "public"."cards" TO service_role;

REVOKE ALL ON TABLE "public"."groups" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."groups" TO authenticated;

GRANT ALL ON TABLE "public"."groups" TO service_role;

REVOKE ALL ON TABLE "public"."card_groups" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."card_groups" TO authenticated;

GRANT ALL ON TABLE "public"."card_groups" TO service_role;

REVOKE ALL ON TABLE "public"."card_notes" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."card_notes" TO authenticated;

GRANT ALL ON TABLE "public"."card_notes" TO service_role;

REVOKE ALL ON TABLE "public"."card_progress" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."card_progress" TO authenticated;

GRANT ALL ON TABLE "public"."card_progress" TO service_role;

REVOKE ALL ON TABLE "public"."learn_last_missed" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."learn_last_missed" TO authenticated;

GRANT ALL ON TABLE "public"."learn_last_missed" TO service_role;

REVOKE ALL ON TABLE "public"."learn_sessions" FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "public"."learn_sessions" TO authenticated;

GRANT ALL ON TABLE "public"."learn_sessions" TO service_role;

REVOKE ALL ON FUNCTION "public"."set_updated_at"() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION "public"."set_updated_at"() TO service_role;
