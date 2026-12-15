export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      news_articles: {
        Row: {
          card_relevant: boolean | null
          current_url: string | null
          event_id: string | null
          event_role: string | null
          event_role_assessed_at: string | null
          event_role_attempts: number
          event_role_reason: string | null
          event_role_retry_at: string | null
          excluded: boolean
          headline: string
          observed_at: string | null
          original_id: string | null
          processed: boolean
          processed_at: string | null
          published_at: string
          rss_credits: string | null
          source_attempts: number
          source_check: Json | null
          source_checked_at: string | null
          source_claimed_until: string | null
          source_id: string
          source_next_at: string | null
          summary: string
          superseded_by: string | null
          tone: string | null
          url: string
        }
        Insert: {
          card_relevant?: boolean | null
          current_url?: string | null
          event_id?: string | null
          event_role?: string | null
          event_role_assessed_at?: string | null
          event_role_attempts?: number
          event_role_reason?: string | null
          event_role_retry_at?: string | null
          excluded?: boolean
          headline: string
          observed_at?: string | null
          original_id?: string | null
          processed?: boolean
          processed_at?: string | null
          published_at: string
          rss_credits?: string | null
          source_attempts?: number
          source_check?: Json | null
          source_checked_at?: string | null
          source_claimed_until?: string | null
          source_id: string
          source_next_at?: string | null
          summary?: string
          superseded_by?: string | null
          tone?: string | null
          url: string
        }
        Update: {
          card_relevant?: boolean | null
          current_url?: string | null
          event_id?: string | null
          event_role?: string | null
          event_role_assessed_at?: string | null
          event_role_attempts?: number
          event_role_reason?: string | null
          event_role_retry_at?: string | null
          excluded?: boolean
          headline?: string
          observed_at?: string | null
          original_id?: string | null
          processed?: boolean
          processed_at?: string | null
          published_at?: string
          rss_credits?: string | null
          source_attempts?: number
          source_check?: Json | null
          source_checked_at?: string | null
          source_claimed_until?: string | null
          source_id?: string
          source_next_at?: string | null
          summary?: string
          superseded_by?: string | null
          tone?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "news_articles_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "news_events"
            referencedColumns: ["id"]
          },
        ]
      }
      news_events: {
        Row: {
          action_line: Json | null
          action_line_at: string | null
          angle_article_urls: Json
          angle_summary: string | null
          angle_summary_at: string | null
          angle_variants: Json
          created_at: string
          id: string
          keywords: string | null
          location: string | null
          needs_refresh: boolean
          role_review_after: string | null
          scope: string | null
          title: string
          topic: string | null
        }
        Insert: {
          action_line?: Json | null
          action_line_at?: string | null
          angle_article_urls?: Json
          angle_summary?: string | null
          angle_summary_at?: string | null
          angle_variants?: Json
          created_at?: string
          id: string
          keywords?: string | null
          location?: string | null
          needs_refresh?: boolean
          role_review_after?: string | null
          scope?: string | null
          title: string
          topic?: string | null
        }
        Update: {
          action_line?: Json | null
          action_line_at?: string | null
          angle_article_urls?: Json
          angle_summary?: string | null
          angle_summary_at?: string | null
          angle_variants?: Json
          created_at?: string
          id?: string
          keywords?: string | null
          location?: string | null
          needs_refresh?: boolean
          role_review_after?: string | null
          scope?: string | null
          title?: string
          topic?: string | null
        }
        Relationships: []
      }
      news_job: {
        Row: {
          feed_validators: Json
          feeds_fetched_at: string | null
          id: string
          last_data_at: string | null
          last_processed: number
          last_run_at: string | null
          last_success_at: string | null
          lease_token: string | null
          lease_until: string | null
          message: string | null
          pending: number
          sources: Json
          status: string
          updated_at: string | null
        }
        Insert: {
          feed_validators?: Json
          feeds_fetched_at?: string | null
          id?: string
          last_data_at?: string | null
          last_processed?: number
          last_run_at?: string | null
          last_success_at?: string | null
          lease_token?: string | null
          lease_until?: string | null
          message?: string | null
          pending?: number
          sources?: Json
          status?: string
          updated_at?: string | null
        }
        Update: {
          feed_validators?: Json
          feeds_fetched_at?: string | null
          id?: string
          last_data_at?: string | null
          last_processed?: number
          last_run_at?: string | null
          last_success_at?: string | null
          lease_token?: string | null
          lease_until?: string | null
          message?: string | null
          pending?: number
          sources?: Json
          status?: string
          updated_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      acquire_news_lease: { Args: { token: string }; Returns: boolean }
      claim_source_checks: {
        Args: {
          backlog_limit: number
          claim_seconds: number
          fresh_limit: number
        }
        Returns: {
          source_attempts: number
          source_id: string
          url: string
        }[]
      }
      commit_news_batch: {
        Args: { assignments: Json; token: string }
        Returns: undefined
      }
      news_original_id: {
        Args: { address: string; publisher: string }
        Returns: string
      }
      refresh_news_events: {
        Args: { token: string; updates: Json }
        Returns: undefined
      }
      save_news_feed: {
        Args: { articles: Json; token: string }
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
