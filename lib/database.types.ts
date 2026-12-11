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
      allocation: {
        Row: {
          created_at: string
          id: string
          order_line_id: string
          qty_base: number
          stock_id: string
          task_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          order_line_id: string
          qty_base: number
          stock_id: string
          task_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          order_line_id?: string
          qty_base?: number
          stock_id?: string
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "allocation_order_line_id_fkey"
            columns: ["order_line_id"]
            isOneToOne: false
            referencedRelation: "order_line"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_stock_id_fkey"
            columns: ["stock_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_stock_id_fkey"
            columns: ["stock_id"]
            isOneToOne: false
            referencedRelation: "stock"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_stock_id_fkey"
            columns: ["stock_id"]
            isOneToOne: false
            referencedRelation: "stock_available"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "guardado_sin_hacer"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "kpi_tarea"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "reabastecimientos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_timing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "allocation_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "trabajo_empezado"
            referencedColumns: ["task_id"]
          },
        ]
      }
      area: {
        Row: {
          barcode: string | null
          code: string
          consolida_pct: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          replenish_pct: number
          short_name: string | null
          site_id: string
          type_code: string
        }
        ComputedFields: never
        Insert: {
          barcode?: string | null
          code: string
          consolida_pct?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          replenish_pct?: number
          short_name?: string | null
          site_id: string
          type_code: string
        }
        Update: {
          barcode?: string | null
          code?: string
          consolida_pct?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          replenish_pct?: number
          short_name?: string | null
          site_id?: string
          type_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "area_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "site"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "area_type_code_fkey"
            columns: ["type_code"]
            isOneToOne: false
            referencedRelation: "area_type"
            referencedColumns: ["code"]
          },
        ]
      }
      area_type: {
        Row: {
          code: string
          is_active: boolean
          is_terminal: boolean
          is_virtual: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          is_active?: boolean
          is_terminal?: boolean
          is_virtual?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          code?: string
          is_active?: boolean
          is_terminal?: boolean
          is_virtual?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          id: number
          new_value: Json | null
          occurred_at: string
          old_value: Json | null
          record_id: string
          table_name: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          id?: never
          new_value?: Json | null
          occurred_at?: string
          old_value?: Json | null
          record_id: string
          table_name: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          id?: never
          new_value?: Json | null
          occurred_at?: string
          old_value?: Json | null
          record_id?: string
          table_name?: string
        }
        Relationships: []
      }
      barcode: {
        Row: {
          code: string
          created_at: string
          id: string
          is_primary: boolean
          packaging_level_id: string
          symbology: Database["public"]["Enums"]["barcode_symbology"]
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_primary?: boolean
          packaging_level_id: string
          symbology: Database["public"]["Enums"]["barcode_symbology"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_primary?: boolean
          packaging_level_id?: string
          symbology?: Database["public"]["Enums"]["barcode_symbology"]
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "barcode_packaging_level_id_fkey"
            columns: ["packaging_level_id"]
            isOneToOne: false
            referencedRelation: "packaging_level"
            referencedColumns: ["id"]
          },
        ]
      }
      box_type: {
        Row: {
          code: string
          is_returnable: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          is_returnable?: boolean
          name: string
        }
        Update: {
          code?: string
          is_returnable?: boolean
          name?: string
        }
        Relationships: []
      }
      carga_huella: {
        Row: {
          codigo: string
          huella: string
          kind: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          codigo: string
          huella: string
          kind: string
          updated_at?: string
        }
        Update: {
          codigo?: string
          huella?: string
          kind?: string
          updated_at?: string
        }
        Relationships: []
      }
      carga_sap: {
        Row: {
          detail: NonNullable<Json>
          file_name: string
          id: string
          kind: string
          rows_read: number
          uploaded_at: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          detail?: NonNullable<Json>
          file_name: string
          id?: string
          kind: string
          rows_read: number
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Update: {
          detail?: NonNullable<Json>
          file_name?: string
          id?: string
          kind?: string
          rows_read?: number
          uploaded_at?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "carga_sap_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "carga_sap_uploaded_by_fkey"
            columns: ["uploaded_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      correo_autorizado: {
        Row: {
          created_at: string
          created_by: string | null
          email: string
          nota: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          email: string
          nota?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string
          nota?: string | null
        }
        Relationships: []
      }
      despacho_marchamo: {
        Row: {
          codigo: string
          corregido_at: string | null
          corregido_by: string | null
          id: string
          orden: number
          order_id: string
          puesto_at: string
          puesto_by: string | null
        }
        ComputedFields: never
        Insert: {
          codigo: string
          corregido_at?: string | null
          corregido_by?: string | null
          id?: string
          orden?: never
          order_id: string
          puesto_at?: string
          puesto_by?: string | null
        }
        Update: {
          codigo?: string
          corregido_at?: string | null
          corregido_by?: string | null
          id?: string
          orden?: never
          order_id?: string
          puesto_at?: string
          puesto_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "despacho_marchamo_corregido_by_fkey"
            columns: ["corregido_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "despacho_marchamo_corregido_by_fkey"
            columns: ["corregido_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "despacho_marchamo_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "despacho_progreso"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "despacho_marchamo_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "sales_order"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "despacho_marchamo_puesto_by_fkey"
            columns: ["puesto_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "despacho_marchamo_puesto_by_fkey"
            columns: ["puesto_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      devolucion: {
        Row: {
          destino_final: string | null
          expiry_date: string | null
          id: string
          location_id: string
          lot: string | null
          motivo: string
          nota: string | null
          order_id: string | null
          origen_adivinado: boolean
          packaging_level_id: string | null
          product_id: string
          qty_base: number
          registrada_at: string
          registrada_por: string | null
          resuelta_at: string | null
          resuelta_por: string | null
        }
        ComputedFields: never
        Insert: {
          destino_final?: string | null
          expiry_date?: string | null
          id?: string
          location_id: string
          lot?: string | null
          motivo: string
          nota?: string | null
          order_id?: string | null
          origen_adivinado?: boolean
          packaging_level_id?: string | null
          product_id: string
          qty_base: number
          registrada_at?: string
          registrada_por?: string | null
          resuelta_at?: string | null
          resuelta_por?: string | null
        }
        Update: {
          destino_final?: string | null
          expiry_date?: string | null
          id?: string
          location_id?: string
          lot?: string | null
          motivo?: string
          nota?: string | null
          order_id?: string | null
          origen_adivinado?: boolean
          packaging_level_id?: string | null
          product_id?: string
          qty_base?: number
          registrada_at?: string
          registrada_por?: string | null
          resuelta_at?: string | null
          resuelta_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_motivo_fkey"
            columns: ["motivo"]
            isOneToOne: false
            referencedRelation: "en_la_jaula"
            referencedColumns: ["motivo_code"]
          },
          {
            foreignKeyName: "devolucion_motivo_fkey"
            columns: ["motivo"]
            isOneToOne: false
            referencedRelation: "motivo_de_devolucion"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "devolucion_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "despacho_progreso"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "sales_order"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_packaging_level_id_fkey"
            columns: ["packaging_level_id"]
            isOneToOne: false
            referencedRelation: "packaging_level"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "devolucion_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "devolucion_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      devolucion_salida: {
        Row: {
          destino: string
          devolucion_id: string
          id: string
          location_id: string | null
          nota: string | null
          qty_base: number
          salio_at: string
          salio_por: string | null
        }
        ComputedFields: never
        Insert: {
          destino: string
          devolucion_id: string
          id?: string
          location_id?: string | null
          nota?: string | null
          qty_base: number
          salio_at?: string
          salio_por?: string | null
        }
        Update: {
          destino?: string
          devolucion_id?: string
          id?: string
          location_id?: string | null
          nota?: string | null
          qty_base?: number
          salio_at?: string
          salio_por?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "devolucion_salida_devolucion_id_fkey"
            columns: ["devolucion_id"]
            isOneToOne: false
            referencedRelation: "devolucion"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_salida_devolucion_id_fkey"
            columns: ["devolucion_id"]
            isOneToOne: false
            referencedRelation: "en_la_jaula"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "devolucion_salida_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
        ]
      }
      dock_door: {
        Row: {
          code: string
          coord_x: number | null
          coord_y: number | null
          direction: Database["public"]["Enums"]["dock_direction"]
          id: string
          is_active: boolean
          purpose_code: string | null
          site_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          coord_x?: number | null
          coord_y?: number | null
          direction: Database["public"]["Enums"]["dock_direction"]
          id?: string
          is_active?: boolean
          purpose_code?: string | null
          site_id: string
        }
        Update: {
          code?: string
          coord_x?: number | null
          coord_y?: number | null
          direction?: Database["public"]["Enums"]["dock_direction"]
          id?: string
          is_active?: boolean
          purpose_code?: string | null
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "dock_door_purpose_fk"
            columns: ["purpose_code", "direction"]
            isOneToOne: false
            referencedRelation: "dock_purpose"
            referencedColumns: ["code", "direction"]
          },
          {
            foreignKeyName: "dock_door_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "site"
            referencedColumns: ["id"]
          },
        ]
      }
      dock_purpose: {
        Row: {
          code: string
          direction: Database["public"]["Enums"]["dock_direction"]
          name: string
          receives_trucks: boolean
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          direction: Database["public"]["Enums"]["dock_direction"]
          name: string
          receives_trucks?: boolean
          sort_order?: number
        }
        Update: {
          code?: string
          direction?: Database["public"]["Enums"]["dock_direction"]
          name?: string
          receives_trucks?: boolean
          sort_order?: number
        }
        Relationships: []
      }
      equipment: {
        Row: {
          code: string
          id: string
          is_active: boolean
          type_code: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          is_active?: boolean
          type_code: string
        }
        Update: {
          code?: string
          id?: string
          is_active?: boolean
          type_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "equipment_type_code_fkey"
            columns: ["type_code"]
            isOneToOne: false
            referencedRelation: "equipment_type"
            referencedColumns: ["code"]
          },
        ]
      }
      equipment_type: {
        Row: {
          code: string
          is_active: boolean
          max_level: number
          min_level: number
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          is_active?: boolean
          max_level: number
          min_level?: number
          name: string
        }
        Update: {
          code?: string
          is_active?: boolean
          max_level?: number
          min_level?: number
          name?: string
        }
        Relationships: []
      }
      inbound_doc: {
        Row: {
          cajas_sap: number | null
          cierre_nota: string | null
          created_at: string
          dock_door_id: string | null
          entrega: string | null
          goods_issue: string | null
          id: string
          mix: string | null
          nota: string | null
          origin_plant: string | null
          pedido: string
          planned_at: string | null
          sin_aviso: boolean
          status: string
          tabulado: string | null
          transporte: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cajas_sap?: number | null
          cierre_nota?: string | null
          created_at?: string
          dock_door_id?: string | null
          entrega?: string | null
          goods_issue?: string | null
          id?: string
          mix?: string | null
          nota?: string | null
          origin_plant?: string | null
          pedido: string
          planned_at?: string | null
          sin_aviso?: boolean
          status?: string
          tabulado?: string | null
          transporte?: string | null
          updated_at?: string
        }
        Update: {
          cajas_sap?: number | null
          cierre_nota?: string | null
          created_at?: string
          dock_door_id?: string | null
          entrega?: string | null
          goods_issue?: string | null
          id?: string
          mix?: string | null
          nota?: string | null
          origin_plant?: string | null
          pedido?: string
          planned_at?: string | null
          sin_aviso?: boolean
          status?: string
          tabulado?: string | null
          transporte?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbound_doc_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "inbound_doc_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "inbound_doc_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "dock_door"
            referencedColumns: ["id"]
          },
        ]
      }
      inbound_line: {
        Row: {
          doc_id: string
          expiry_date: string | null
          id: string
          line_no: number
          lot: string | null
          product_id: string
          qty_cases: number
        }
        ComputedFields: never
        Insert: {
          doc_id: string
          expiry_date?: string | null
          id?: string
          line_no: number
          lot?: string | null
          product_id: string
          qty_cases: number
        }
        Update: {
          doc_id?: string
          expiry_date?: string | null
          id?: string
          line_no?: number
          lot?: string | null
          product_id?: string
          qty_cases?: number
        }
        Relationships: [
          {
            foreignKeyName: "inbound_line_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_doc"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_line_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_progress"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_line_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "ingreso_abierto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inbound_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inbound_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      inbound_pallet: {
        Row: {
          doc_id: string
          expiry_date: string | null
          id: string
          lot: string | null
          no_llego_at: string | null
          pallet_code: string
          product_id: string
          qty_cases: number
          received_at: string | null
          received_by: string | null
          received_cases: number | null
          received_lpn_id: string | null
        }
        ComputedFields: never
        Insert: {
          doc_id: string
          expiry_date?: string | null
          id?: string
          lot?: string | null
          no_llego_at?: string | null
          pallet_code: string
          product_id: string
          qty_cases: number
          received_at?: string | null
          received_by?: string | null
          received_cases?: number | null
          received_lpn_id?: string | null
        }
        Update: {
          doc_id?: string
          expiry_date?: string | null
          id?: string
          lot?: string | null
          no_llego_at?: string | null
          pallet_code?: string
          product_id?: string
          qty_cases?: number
          received_at?: string | null
          received_by?: string | null
          received_cases?: number | null
          received_lpn_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inbound_pallet_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_doc"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_progress"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "ingreso_abierto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inbound_pallet_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inbound_pallet_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_by_fkey"
            columns: ["received_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_lpn_id_fkey"
            columns: ["received_lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_lpn_id_fkey"
            columns: ["received_lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_lpn_id_fkey"
            columns: ["received_lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
        ]
      }
      ingreso_marchamo: {
        Row: {
          codigo: string
          corregido_at: string | null
          corregido_by: string | null
          doc_id: string
          id: string
          orden: number
          puesto_at: string
          puesto_by: string | null
        }
        ComputedFields: never
        Insert: {
          codigo: string
          corregido_at?: string | null
          corregido_by?: string | null
          doc_id: string
          id?: string
          orden?: never
          puesto_at?: string
          puesto_by?: string | null
        }
        Update: {
          codigo?: string
          corregido_at?: string | null
          corregido_by?: string | null
          doc_id?: string
          id?: string
          orden?: never
          puesto_at?: string
          puesto_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ingreso_marchamo_corregido_by_fkey"
            columns: ["corregido_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingreso_marchamo_corregido_by_fkey"
            columns: ["corregido_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingreso_marchamo_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_doc"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingreso_marchamo_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_progress"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingreso_marchamo_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "ingreso_abierto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingreso_marchamo_puesto_by_fkey"
            columns: ["puesto_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ingreso_marchamo_puesto_by_fkey"
            columns: ["puesto_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      lane: {
        Row: {
          aisle_code: string | null
          code: string
          depth: number
          id: string
          zone_id: string
        }
        ComputedFields: never
        Insert: {
          aisle_code?: string | null
          code: string
          depth?: number
          id?: string
          zone_id: string
        }
        Update: {
          aisle_code?: string | null
          code?: string
          depth?: number
          id?: string
          zone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lane_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "zone"
            referencedColumns: ["id"]
          },
        ]
      }
      location: {
        Row: {
          barcode: string
          bay: number | null
          carril: string | null
          code: string
          coord_x: number | null
          coord_y: number | null
          coord_z: number | null
          created_at: string
          depth_index: number
          dist_despacho_m: number | null
          grupo: string | null
          id: string
          kind: Database["public"]["Enums"]["location_type"]
          lane_id: string
          level: number
          max_height_mm: number | null
          max_pallets_stacked: number | null
          max_weight_kg: number | null
          pick_sequence: number | null
          reserved_by_task_id: string | null
          reserved_until: string | null
          retired_at: string | null
          status: Database["public"]["Enums"]["location_status"]
          updated_at: string
          usage_code: string
        }
        ComputedFields: never
        Insert: {
          barcode: string
          bay?: number | null
          carril?: never
          code: string
          coord_x?: number | null
          coord_y?: number | null
          coord_z?: number | null
          created_at?: string
          depth_index?: number
          dist_despacho_m?: number | null
          grupo?: string | null
          id?: string
          kind: Database["public"]["Enums"]["location_type"]
          lane_id: string
          level?: number
          max_height_mm?: number | null
          max_pallets_stacked?: number | null
          max_weight_kg?: number | null
          pick_sequence?: number | null
          reserved_by_task_id?: string | null
          reserved_until?: string | null
          retired_at?: string | null
          status?: Database["public"]["Enums"]["location_status"]
          updated_at?: string
          usage_code?: string
        }
        Update: {
          barcode?: string
          bay?: number | null
          carril?: never
          code?: string
          coord_x?: number | null
          coord_y?: number | null
          coord_z?: number | null
          created_at?: string
          depth_index?: number
          dist_despacho_m?: number | null
          grupo?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["location_type"]
          lane_id?: string
          level?: number
          max_height_mm?: number | null
          max_pallets_stacked?: number | null
          max_weight_kg?: number | null
          pick_sequence?: number | null
          reserved_by_task_id?: string | null
          reserved_until?: string | null
          retired_at?: string | null
          status?: Database["public"]["Enums"]["location_status"]
          updated_at?: string
          usage_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "location_lane_id_fkey"
            columns: ["lane_id"]
            isOneToOne: false
            referencedRelation: "lane"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "guardado_sin_hacer"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "kpi_tarea"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "reabastecimientos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "task"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "task_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "task_timing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_reserved_by_task_id_fkey"
            columns: ["reserved_by_task_id"]
            isOneToOne: false
            referencedRelation: "trabajo_empezado"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "location_usage_code_fkey"
            columns: ["usage_code"]
            isOneToOne: false
            referencedRelation: "location_usage"
            referencedColumns: ["code"]
          },
        ]
      }
      location_area: {
        Row: {
          area_id: string
          location_id: string
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          area_id: string
          location_id: string
          valid_from?: string
          valid_to?: string | null
        }
        Update: {
          area_id?: string
          location_id?: string
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "location_area_area_id_fkey"
            columns: ["area_id"]
            isOneToOne: false
            referencedRelation: "area"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_area_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
        ]
      }
      location_tag: {
        Row: {
          location_id: string
          tag_id: string
          valid_from: string
          valid_to: string | null
        }
        ComputedFields: never
        Insert: {
          location_id: string
          tag_id: string
          valid_from?: string
          valid_to?: string | null
        }
        Update: {
          location_id?: string
          tag_id?: string
          valid_from?: string
          valid_to?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_tag_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "location_tag_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tag"
            referencedColumns: ["id"]
          },
        ]
      }
      location_usage: {
        Row: {
          code: string
          holds_product: boolean
          is_active: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          holds_product?: boolean
          is_active?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          code?: string
          holds_product?: boolean
          is_active?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      lpn: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          id: string
          level: Database["public"]["Enums"]["packaging_code"]
          parent_id: string | null
          source: string
          status: Database["public"]["Enums"]["lpn_status"]
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          id?: string
          level?: Database["public"]["Enums"]["packaging_code"]
          parent_id?: string | null
          source?: string
          status?: Database["public"]["Enums"]["lpn_status"]
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          id?: string
          level?: Database["public"]["Enums"]["packaging_code"]
          parent_id?: string | null
          source?: string
          status?: Database["public"]["Enums"]["lpn_status"]
        }
        Relationships: [
          {
            foreignKeyName: "lpn_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "lpn_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "lpn_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
        ]
      }
      motivo_de_devolucion: {
        Row: {
          code: string
          destino: string
          is_active: boolean
          name: string
          reason_code: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          destino: string
          is_active?: boolean
          name: string
          reason_code: string
          sort_order?: number
        }
        Update: {
          code?: string
          destino?: string
          is_active?: boolean
          name?: string
          reason_code?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "motivo_de_devolucion_reason_code_fkey"
            columns: ["reason_code"]
            isOneToOne: false
            referencedRelation: "motivo_de_desguace"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "motivo_de_devolucion_reason_code_fkey"
            columns: ["reason_code"]
            isOneToOne: false
            referencedRelation: "reason_code"
            referencedColumns: ["code"]
          },
        ]
      }
      order_line: {
        Row: {
          checked_at: string | null
          checked_by: string | null
          checked_qty_base: number | null
          corregido_at: string | null
          corregido_by: string | null
          id: string
          line_no: number
          order_id: string
          packaging_level_id: string | null
          product_id: string
          qty_base: number
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          checked_by?: string | null
          checked_qty_base?: number | null
          corregido_at?: string | null
          corregido_by?: string | null
          id?: string
          line_no: number
          order_id: string
          packaging_level_id?: string | null
          product_id: string
          qty_base: number
        }
        Update: {
          checked_at?: string | null
          checked_by?: string | null
          checked_qty_base?: number | null
          corregido_at?: string | null
          corregido_by?: string | null
          id?: string
          line_no?: number
          order_id?: string
          packaging_level_id?: string | null
          product_id?: string
          qty_base?: number
        }
        Relationships: [
          {
            foreignKeyName: "order_line_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_checked_by_fkey"
            columns: ["checked_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_corregido_by_fkey"
            columns: ["corregido_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_corregido_by_fkey"
            columns: ["corregido_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "despacho_progreso"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "sales_order"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_packaging_level_id_fkey"
            columns: ["packaging_level_id"]
            isOneToOne: false
            referencedRelation: "packaging_level"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "order_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "order_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_line_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      packaging_form: {
        Row: {
          code: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          name: string
          sort_order?: number
        }
        Update: {
          code?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      packaging_level: {
        Row: {
          box_type_code: string | null
          code: Database["public"]["Enums"]["packaging_code"]
          gross_weight_g: number | null
          height_mm: number | null
          id: string
          is_pick_unit: boolean
          is_receipt_unit: boolean
          is_sellable: boolean
          length_mm: number | null
          net_weight_g: number | null
          product_id: string
          qty_base_units: number
          width_mm: number | null
        }
        ComputedFields: never
        Insert: {
          box_type_code?: string | null
          code: Database["public"]["Enums"]["packaging_code"]
          gross_weight_g?: number | null
          height_mm?: number | null
          id?: string
          is_pick_unit?: boolean
          is_receipt_unit?: boolean
          is_sellable?: boolean
          length_mm?: number | null
          net_weight_g?: number | null
          product_id: string
          qty_base_units: number
          width_mm?: number | null
        }
        Update: {
          box_type_code?: string | null
          code?: Database["public"]["Enums"]["packaging_code"]
          gross_weight_g?: number | null
          height_mm?: number | null
          id?: string
          is_pick_unit?: boolean
          is_receipt_unit?: boolean
          is_sellable?: boolean
          length_mm?: number | null
          net_weight_g?: number | null
          product_id?: string
          qty_base_units?: number
          width_mm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "packaging_level_box_type_code_fkey"
            columns: ["box_type_code"]
            isOneToOne: false
            referencedRelation: "box_type"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "packaging_level_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "packaging_level_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "packaging_level_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "packaging_level_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "packaging_level_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      pallet_config: {
        Row: {
          allows_stacking: boolean
          cases_per_layer: number | null
          cases_per_pallet: number
          id: string
          is_default: boolean
          layers: number | null
          max_stack: number | null
          pallet_type_code: string
          product_id: string
          total_height_mm: number | null
          total_weight_kg: number | null
        }
        ComputedFields: never
        Insert: {
          allows_stacking?: boolean
          cases_per_layer?: number | null
          cases_per_pallet: number
          id?: string
          is_default?: boolean
          layers?: number | null
          max_stack?: number | null
          pallet_type_code: string
          product_id: string
          total_height_mm?: number | null
          total_weight_kg?: number | null
        }
        Update: {
          allows_stacking?: boolean
          cases_per_layer?: number | null
          cases_per_pallet?: number
          id?: string
          is_default?: boolean
          layers?: number | null
          max_stack?: number | null
          pallet_type_code?: string
          product_id?: string
          total_height_mm?: number | null
          total_weight_kg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pallet_config_pallet_type_code_fkey"
            columns: ["pallet_type_code"]
            isOneToOne: false
            referencedRelation: "pallet_type"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "pallet_config_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "pallet_config_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "pallet_config_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pallet_config_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pallet_config_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      pallet_type: {
        Row: {
          code: string
          height_mm: number
          length_mm: number
          name: string
          tare_weight_g: number
          width_mm: number
        }
        ComputedFields: never
        Insert: {
          code: string
          height_mm: number
          length_mm: number
          name: string
          tare_weight_g: number
          width_mm: number
        }
        Update: {
          code?: string
          height_mm?: number
          length_mm?: number
          name?: string
          tare_weight_g?: number
          width_mm?: number
        }
        Relationships: []
      }
      print_job: {
        Row: {
          created_at: string
          created_by: string | null
          error: string | null
          id: number
          lpn_id: string | null
          printed_at: string | null
          status: Database["public"]["Enums"]["print_status"]
          titulo: string
          zpl: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: never
          lpn_id?: string | null
          printed_at?: string | null
          status?: Database["public"]["Enums"]["print_status"]
          titulo: string
          zpl: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          error?: string | null
          id?: never
          lpn_id?: string | null
          printed_at?: string | null
          status?: Database["public"]["Enums"]["print_status"]
          titulo?: string
          zpl?: string
        }
        Relationships: [
          {
            foreignKeyName: "print_job_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "print_job_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "print_job_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
        ]
      }
      product: {
        Row: {
          base_code: string | null
          base_uom: string
          brand: string | null
          category_id: string | null
          contamination_class:
            | Database["public"]["Enums"]["contamination_class"]
            | null
          created_at: string
          external_barcode_hint: string | null
          external_source: string | null
          humidity_sensitive: boolean
          id: string
          is_fragile: boolean
          min_days_on_dispatch: number | null
          name: string
          packaging_form_code: string | null
          requires_fefo: boolean
          sector: string | null
          shelf_life_days: number | null
          sku: string
          status: Database["public"]["Enums"]["product_status"]
          temp_max_c: number | null
          temp_min_c: number | null
          type_code: string
          units_label: string | null
          updated_at: string
          variant: string | null
          weight_category: Database["public"]["Enums"]["weight_category"] | null
        }
        ComputedFields: never
        Insert: {
          base_code?: string | null
          base_uom: string
          brand?: string | null
          category_id?: string | null
          contamination_class?:
            | Database["public"]["Enums"]["contamination_class"]
            | null
          created_at?: string
          external_barcode_hint?: string | null
          external_source?: string | null
          humidity_sensitive?: boolean
          id?: string
          is_fragile?: boolean
          min_days_on_dispatch?: number | null
          name: string
          packaging_form_code?: string | null
          requires_fefo?: boolean
          sector?: string | null
          shelf_life_days?: number | null
          sku: string
          status?: Database["public"]["Enums"]["product_status"]
          temp_max_c?: number | null
          temp_min_c?: number | null
          type_code?: string
          units_label?: string | null
          updated_at?: string
          variant?: string | null
          weight_category?:
            | Database["public"]["Enums"]["weight_category"]
            | null
        }
        Update: {
          base_code?: string | null
          base_uom?: string
          brand?: string | null
          category_id?: string | null
          contamination_class?:
            | Database["public"]["Enums"]["contamination_class"]
            | null
          created_at?: string
          external_barcode_hint?: string | null
          external_source?: string | null
          humidity_sensitive?: boolean
          id?: string
          is_fragile?: boolean
          min_days_on_dispatch?: number | null
          name?: string
          packaging_form_code?: string | null
          requires_fefo?: boolean
          sector?: string | null
          shelf_life_days?: number | null
          sku?: string
          status?: Database["public"]["Enums"]["product_status"]
          temp_max_c?: number | null
          temp_min_c?: number | null
          type_code?: string
          units_label?: string | null
          updated_at?: string
          variant?: string | null
          weight_category?:
            | Database["public"]["Enums"]["weight_category"]
            | null
        }
        Relationships: [
          {
            foreignKeyName: "product_base_uom_fkey"
            columns: ["base_uom"]
            isOneToOne: false
            referencedRelation: "uom"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "product_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "product_category"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_packaging_form_code_fkey"
            columns: ["packaging_form_code"]
            isOneToOne: false
            referencedRelation: "packaging_form"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "product_type_code_fkey"
            columns: ["type_code"]
            isOneToOne: false
            referencedRelation: "product_type"
            referencedColumns: ["code"]
          },
        ]
      }
      product_category: {
        Row: {
          code: string
          id: string
          name: string
          parent_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          name: string
          parent_id?: string | null
        }
        Update: {
          code?: string
          id?: string
          name?: string
          parent_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_category_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "product_category"
            referencedColumns: ["id"]
          },
        ]
      }
      product_forecast: {
        Row: {
          cases: number
          cases_per_pallet: number | null
          id: string
          name: string | null
          pallets: number
          period: number
          product_id: string | null
          sku: string
          updated_at: string
          year: number
          zona: string
        }
        ComputedFields: never
        Insert: {
          cases: number
          cases_per_pallet?: number | null
          id?: string
          name?: string | null
          pallets: number
          period: number
          product_id?: string | null
          sku: string
          updated_at?: string
          year: number
          zona: string
        }
        Update: {
          cases?: number
          cases_per_pallet?: number | null
          id?: string
          name?: string | null
          pallets?: number
          period?: number
          product_id?: string | null
          sku?: string
          updated_at?: string
          year?: number
          zona?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      product_label_profile: {
        Row: {
          assessed_at: string | null
          has_expiry: boolean
          has_gtin: boolean
          has_lot: boolean
          has_unique_case_code: boolean
          product_id: string
          source: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assessed_at?: string | null
          has_expiry?: boolean
          has_gtin?: boolean
          has_lot?: boolean
          has_unique_case_code?: boolean
          product_id: string
          source?: string | null
          updated_at?: string
        }
        Update: {
          assessed_at?: string | null
          has_expiry?: boolean
          has_gtin?: boolean
          has_lot?: boolean
          has_unique_case_code?: boolean
          product_id?: string
          source?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_label_profile_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_label_profile_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_label_profile_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_label_profile_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_label_profile_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      product_type: {
        Row: {
          code: string
          is_active: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          code: string
          is_active?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          code?: string
          is_active?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      profile: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_code: string | null
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          employee_code?: string | null
          full_name: string
          id: string
          is_active?: boolean
          role?: Database["public"]["Enums"]["user_role"]
          roles_extra?: Database["public"]["Enums"]["user_role"][]
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          employee_code?: string | null
          full_name?: string
          id?: string
          is_active?: boolean
          role?: Database["public"]["Enums"]["user_role"]
          roles_extra?: Database["public"]["Enums"]["user_role"][]
          updated_at?: string
        }
        Relationships: []
      }
      push_celular: {
        Row: {
          aparato: string | null
          auth: string
          creada_at: string
          endpoint: string
          id: string
          p256dh: string
          profile_id: string
          vista_at: string
        }
        ComputedFields: never
        Insert: {
          aparato?: string | null
          auth: string
          creada_at?: string
          endpoint: string
          id?: string
          p256dh: string
          profile_id: string
          vista_at?: string
        }
        Update: {
          aparato?: string | null
          auth?: string
          creada_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          profile_id?: string
          vista_at?: string
        }
        Relationships: []
      }
      reason_code: {
        Row: {
          affects_inventory: boolean
          category: Database["public"]["Enums"]["reason_category"]
          code: string
          description: string | null
          is_active: boolean
          ledger_account: string | null
          name: string
          requires_note: boolean
          requires_photo: boolean
          requires_supervisor: boolean
          sap_class: string | null
          sap_code: string | null
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          affects_inventory?: boolean
          category: Database["public"]["Enums"]["reason_category"]
          code: string
          description?: string | null
          is_active?: boolean
          ledger_account?: string | null
          name: string
          requires_note?: boolean
          requires_photo?: boolean
          requires_supervisor?: boolean
          sap_class?: string | null
          sap_code?: string | null
          sort_order?: number
        }
        Update: {
          affects_inventory?: boolean
          category?: Database["public"]["Enums"]["reason_category"]
          code?: string
          description?: string | null
          is_active?: boolean
          ledger_account?: string | null
          name?: string
          requires_note?: boolean
          requires_photo?: boolean
          requires_supervisor?: boolean
          sap_class?: string | null
          sap_code?: string | null
          sort_order?: number
        }
        Relationships: []
      }
      returnable_count: {
        Row: {
          location_id: string
          qty: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          location_id: string
          qty?: number
          updated_at?: string
        }
        Update: {
          location_id?: string
          qty?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "returnable_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: true
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
        ]
      }
      returnable_movement: {
        Row: {
          actor_id: string | null
          delta: number
          id: number
          location_id: string
          note: string | null
          occurred_at: string
          qty_after: number
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          delta: number
          id?: never
          location_id: string
          note?: string | null
          occurred_at?: string
          qty_after: number
        }
        Update: {
          actor_id?: string | null
          delta?: number
          id?: never
          location_id?: string
          note?: string | null
          occurred_at?: string
          qty_after?: number
        }
        Relationships: [
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "returnable_movement_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
        ]
      }
      sales_order: {
        Row: {
          code: string
          created_at: string
          created_by: string | null
          customer: string | null
          dock_door_id: string | null
          entregas: string[] | null
          id: string
          released_at: string | null
          released_by: string | null
          ship_note: string | null
          shipped_at: string | null
          status: Database["public"]["Enums"]["order_status"]
          transporte: string | null
          wave_id: string | null
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          created_by?: string | null
          customer?: string | null
          dock_door_id?: string | null
          entregas?: string[] | null
          id?: string
          released_at?: string | null
          released_by?: string | null
          ship_note?: string | null
          shipped_at?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          transporte?: string | null
          wave_id?: string | null
        }
        Update: {
          code?: string
          created_at?: string
          created_by?: string | null
          customer?: string | null
          dock_door_id?: string | null
          entregas?: string[] | null
          id?: string
          released_at?: string | null
          released_by?: string | null
          ship_note?: string | null
          shipped_at?: string | null
          status?: Database["public"]["Enums"]["order_status"]
          transporte?: string | null
          wave_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sales_order_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "sales_order_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "sales_order_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "dock_door"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_order_released_by_fkey"
            columns: ["released_by"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_order_released_by_fkey"
            columns: ["released_by"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sales_order_wave_id_fkey"
            columns: ["wave_id"]
            isOneToOne: false
            referencedRelation: "wave"
            referencedColumns: ["id"]
          },
        ]
      }
      sap_stock: {
        Row: {
          almacen: string | null
          blocked_base: number
          centro: string
          free_base: number
          id: string
          name: string | null
          pending_base: number
          product_id: string | null
          sku: string
          taken_on: string
          transit_base: number
          uom: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          almacen?: string | null
          blocked_base?: number
          centro: string
          free_base?: number
          id?: string
          name?: string | null
          pending_base?: number
          product_id?: string | null
          sku: string
          taken_on: string
          transit_base?: number
          uom: string
          updated_at?: string
        }
        Update: {
          almacen?: string | null
          blocked_base?: number
          centro?: string
          free_base?: number
          id?: string
          name?: string | null
          pending_base?: number
          product_id?: string | null
          sku?: string
          taken_on?: string
          transit_base?: number
          uom?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sap_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "sap_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "sap_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sap_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sap_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      shift_assignment: {
        Row: {
          auto_closed: boolean
          dock_door_id: string | null
          ended_at: string | null
          equipment_id: string | null
          equipment_type_code: string | null
          flow: string
          id: string
          pause_note: string | null
          paused_at: string | null
          profile_id: string
          started_at: string
          working_role: Database["public"]["Enums"]["user_role"] | null
        }
        ComputedFields: never
        Insert: {
          auto_closed?: boolean
          dock_door_id?: string | null
          ended_at?: string | null
          equipment_id?: string | null
          equipment_type_code?: string | null
          flow?: string
          id?: string
          pause_note?: string | null
          paused_at?: string | null
          profile_id: string
          started_at?: string
          working_role?: Database["public"]["Enums"]["user_role"] | null
        }
        Update: {
          auto_closed?: boolean
          dock_door_id?: string | null
          ended_at?: string | null
          equipment_id?: string | null
          equipment_type_code?: string | null
          flow?: string
          id?: string
          pause_note?: string | null
          paused_at?: string | null
          profile_id?: string
          started_at?: string
          working_role?: Database["public"]["Enums"]["user_role"] | null
        }
        Relationships: [
          {
            foreignKeyName: "shift_assignment_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "shift_assignment_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "shift_assignment_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "dock_door"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_assignment_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_assignment_equipment_type_code_fkey"
            columns: ["equipment_type_code"]
            isOneToOne: false
            referencedRelation: "equipment_type"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "shift_assignment_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_assignment_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      siembra_sap: {
        Row: {
          apilado: number | null
          base_pallet: number | null
          case_id: string | null
          clase: string | null
          estado: string | null
          fase: number | null
          location_id: string | null
          lote: string | null
          matricula: string | null
          n: number | null
          product_id: string | null
          rango: number | null
          sku: string | null
          vence: string | null
        }
        ComputedFields: never
        Insert: {
          apilado?: number | null
          base_pallet?: number | null
          case_id?: string | null
          clase?: string | null
          estado?: string | null
          fase?: number | null
          location_id?: string | null
          lote?: string | null
          matricula?: string | null
          n?: number | null
          product_id?: string | null
          rango?: number | null
          sku?: string | null
          vence?: string | null
        }
        Update: {
          apilado?: number | null
          base_pallet?: number | null
          case_id?: string | null
          clase?: string | null
          estado?: string | null
          fase?: number | null
          location_id?: string | null
          lote?: string | null
          matricula?: string | null
          n?: number | null
          product_id?: string | null
          rango?: number | null
          sku?: string | null
          vence?: string | null
        }
        Relationships: []
      }
      site: {
        Row: {
          abc_a_pct: number
          abc_b_pct: number
          close_after_idle_minutes: number
          code: string
          created_at: string
          dias_en_jaula_avisa: number
          expiry_block_days: number
          expiry_warning_days: number
          forecast_zone: string
          hand_pick_level: number
          hold_location_minutes: number
          id: string
          max_shift_hours: number
          name: string
          sap_centro: string
          segrega_no_alimento: boolean
          time_zone: string
        }
        ComputedFields: never
        Insert: {
          abc_a_pct?: number
          abc_b_pct?: number
          close_after_idle_minutes?: number
          code: string
          created_at?: string
          dias_en_jaula_avisa?: number
          expiry_block_days?: number
          expiry_warning_days?: number
          forecast_zone?: string
          hand_pick_level?: number
          hold_location_minutes?: number
          id?: string
          max_shift_hours?: number
          name: string
          sap_centro?: string
          segrega_no_alimento?: boolean
          time_zone?: string
        }
        Update: {
          abc_a_pct?: number
          abc_b_pct?: number
          close_after_idle_minutes?: number
          code?: string
          created_at?: string
          dias_en_jaula_avisa?: number
          expiry_block_days?: number
          expiry_warning_days?: number
          forecast_zone?: string
          hand_pick_level?: number
          hold_location_minutes?: number
          id?: string
          max_shift_hours?: number
          name?: string
          sap_centro?: string
          segrega_no_alimento?: boolean
          time_zone?: string
        }
        Relationships: []
      }
      stock: {
        Row: {
          expiry_date: string | null
          id: string
          location_id: string
          lot: string | null
          lpn_id: string | null
          product_id: string
          qty_allocated: number
          qty_base: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          expiry_date?: string | null
          id?: string
          location_id: string
          lot?: string | null
          lpn_id?: string | null
          product_id: string
          qty_allocated?: number
          qty_base: number
          updated_at?: string
        }
        Update: {
          expiry_date?: string | null
          id?: string
          location_id?: string
          lot?: string | null
          lpn_id?: string | null
          product_id?: string
          qty_allocated?: number
          qty_base?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      stock_count: {
        Row: {
          counted_at: string
          counted_by: string | null
          expiry_date: string | null
          id: string
          location_id: string
          lot: string | null
          lpn_id: string | null
          movement_id: number | null
          note: string | null
          product_id: string
          qty_expected: number
          qty_found: number
          task_id: string | null
        }
        ComputedFields: never
        Insert: {
          counted_at?: string
          counted_by?: string | null
          expiry_date?: string | null
          id?: string
          location_id: string
          lot?: string | null
          lpn_id?: string | null
          movement_id?: number | null
          note?: string | null
          product_id: string
          qty_expected: number
          qty_found: number
          task_id?: string | null
        }
        Update: {
          counted_at?: string
          counted_by?: string | null
          expiry_date?: string | null
          id?: string
          location_id?: string
          lot?: string | null
          lpn_id?: string | null
          movement_id?: number | null
          note?: string | null
          product_id?: string
          qty_expected?: number
          qty_found?: number
          task_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_count_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_count_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_movement_id_fkey"
            columns: ["movement_id"]
            isOneToOne: false
            referencedRelation: "stock_movement"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_count_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_count_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "guardado_sin_hacer"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "kpi_tarea"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "reabastecimientos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_timing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "trabajo_empezado"
            referencedColumns: ["task_id"]
          },
        ]
      }
      stock_movement: {
        Row: {
          actor_id: string | null
          detached: boolean | null
          device_id: string | null
          equipment_id: string | null
          expiry_date: string | null
          from_location_id: string | null
          hash: string
          id: number
          idempotency_key: string | null
          lot: string | null
          lpn_id: string | null
          note: string | null
          occurred_at: string
          packaging_level_id: string | null
          prev_hash: string | null
          product_id: string
          qty_base: number
          reason_code: string | null
          task_id: string | null
          to_location_id: string | null
          type: Database["public"]["Enums"]["movement_type"]
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          detached?: boolean | null
          device_id?: string | null
          equipment_id?: string | null
          expiry_date?: string | null
          from_location_id?: string | null
          hash: string
          id?: never
          idempotency_key?: string | null
          lot?: string | null
          lpn_id?: string | null
          note?: string | null
          occurred_at?: string
          packaging_level_id?: string | null
          prev_hash?: string | null
          product_id: string
          qty_base: number
          reason_code?: string | null
          task_id?: string | null
          to_location_id?: string | null
          type: Database["public"]["Enums"]["movement_type"]
        }
        Update: {
          actor_id?: string | null
          detached?: boolean | null
          device_id?: string | null
          equipment_id?: string | null
          expiry_date?: string | null
          from_location_id?: string | null
          hash?: string
          id?: never
          idempotency_key?: string | null
          lot?: string | null
          lpn_id?: string | null
          note?: string | null
          occurred_at?: string
          packaging_level_id?: string | null
          prev_hash?: string | null
          product_id?: string
          qty_base?: number
          reason_code?: string | null
          task_id?: string | null
          to_location_id?: string | null
          type?: Database["public"]["Enums"]["movement_type"]
        }
        Relationships: [
          {
            foreignKeyName: "stock_movement_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "equipment"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_movement_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_movement_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_packaging_level_id_fkey"
            columns: ["packaging_level_id"]
            isOneToOne: false
            referencedRelation: "packaging_level"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_movement_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_movement_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_movement_reason_code_fkey"
            columns: ["reason_code"]
            isOneToOne: false
            referencedRelation: "motivo_de_desguace"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "stock_movement_reason_code_fkey"
            columns: ["reason_code"]
            isOneToOne: false
            referencedRelation: "reason_code"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_movement_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
        ]
      }
      tag: {
        Row: {
          code: string
          id: string
          is_active: boolean
          kind: string
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          id?: string
          is_active?: boolean
          kind: string
          name: string
        }
        Update: {
          code?: string
          id?: string
          is_active?: boolean
          kind?: string
          name?: string
        }
        Relationships: []
      }
      tarea_devuelta: {
        Row: {
          de_quien: string | null
          id: number
          occurred_at: string
          por_quien: string | null
          razon: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          de_quien?: string | null
          id?: never
          occurred_at?: string
          por_quien?: string | null
          razon: string
          task_id: string
        }
        Update: {
          de_quien?: string | null
          id?: never
          occurred_at?: string
          por_quien?: string | null
          razon?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "guardado_sin_hacer"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "kpi_tarea"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "reabastecimientos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_timing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tarea_devuelta_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "trabajo_empezado"
            referencedColumns: ["task_id"]
          },
        ]
      }
      task: {
        Row: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_at?: string | null
          assigned_to?: string | null
          closed_reason?: string | null
          completed_at?: string | null
          created_at?: string
          expiry_date?: string | null
          flow?: string | null
          from_location_id?: string | null
          full_pallet?: boolean
          id?: string
          lot?: string | null
          lpn_id?: string | null
          min_level?: number | null
          packaging_level_id?: string | null
          priority?: number
          product_id?: string | null
          qty_base?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          to_location_id?: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id?: string | null
          zone_id?: string | null
        }
        Update: {
          assigned_at?: string | null
          assigned_to?: string | null
          closed_reason?: string | null
          completed_at?: string | null
          created_at?: string
          expiry_date?: string | null
          flow?: string | null
          from_location_id?: string | null
          full_pallet?: boolean
          id?: string
          lot?: string | null
          lpn_id?: string | null
          min_level?: number | null
          packaging_level_id?: string | null
          priority?: number
          product_id?: string | null
          qty_base?: number | null
          started_at?: string | null
          status?: Database["public"]["Enums"]["task_status"]
          to_location_id?: string | null
          type?: Database["public"]["Enums"]["task_type"]
          wave_id?: string | null
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "task_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "task_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_packaging_level_id_fkey"
            columns: ["packaging_level_id"]
            isOneToOne: false
            referencedRelation: "packaging_level"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_wave_id_fkey"
            columns: ["wave_id"]
            isOneToOne: false
            referencedRelation: "wave"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "zone"
            referencedColumns: ["id"]
          },
        ]
      }
      uom: {
        Row: {
          code: string
          kind: Database["public"]["Enums"]["uom_kind"]
          name: string
        }
        ComputedFields: never
        Insert: {
          code: string
          kind: Database["public"]["Enums"]["uom_kind"]
          name: string
        }
        Update: {
          code?: string
          kind?: Database["public"]["Enums"]["uom_kind"]
          name?: string
        }
        Relationships: []
      }
      wave: {
        Row: {
          code: string
          created_at: string
          cutoff_at: string | null
          dock_door_id: string | null
          id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          cutoff_at?: string | null
          dock_door_id?: string | null
          id?: string
        }
        Update: {
          code?: string
          created_at?: string
          cutoff_at?: string | null
          dock_door_id?: string | null
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wave_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "wave_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["dock_door_id"]
          },
          {
            foreignKeyName: "wave_dock_door_id_fkey"
            columns: ["dock_door_id"]
            isOneToOne: false
            referencedRelation: "dock_door"
            referencedColumns: ["id"]
          },
        ]
      }
      zone: {
        Row: {
          abc_class: Database["public"]["Enums"]["abc_class"] | null
          code: string
          id: string
          kind: Database["public"]["Enums"]["zone_type"]
          name: string
          site_id: string
        }
        ComputedFields: never
        Insert: {
          abc_class?: Database["public"]["Enums"]["abc_class"] | null
          code: string
          id?: string
          kind: Database["public"]["Enums"]["zone_type"]
          name: string
          site_id: string
        }
        Update: {
          abc_class?: Database["public"]["Enums"]["abc_class"] | null
          code?: string
          id?: string
          kind?: Database["public"]["Enums"]["zone_type"]
          name?: string
          site_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zone_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "site"
            referencedColumns: ["id"]
          },
        ]
      }
      zone_spec: {
        Row: {
          aisle_width_mm: number | null
          bays: number
          bays_per_frame: number
          depth_columns: number
          is_provisional: boolean
          lane_depth: number
          level_height_mm: number | null
          levels: number
          max_pallets_stacked: number | null
          max_weight_kg: number | null
          source: string | null
          zone_id: string
        }
        ComputedFields: never
        Insert: {
          aisle_width_mm?: number | null
          bays: number
          bays_per_frame?: number
          depth_columns: number
          is_provisional?: boolean
          lane_depth?: number
          level_height_mm?: number | null
          levels?: number
          max_pallets_stacked?: number | null
          max_weight_kg?: number | null
          source?: string | null
          zone_id: string
        }
        Update: {
          aisle_width_mm?: number | null
          bays?: number
          bays_per_frame?: number
          depth_columns?: number
          is_provisional?: boolean
          lane_depth?: number
          level_height_mm?: number | null
          levels?: number
          max_pallets_stacked?: number | null
          max_weight_kg?: number | null
          source?: string | null
          zone_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "zone_spec_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: true
            referencedRelation: "zone"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      anden_de_carga: {
        Row: {
          anden: string | null
          dock_door_id: string | null
          location_id: string | null
          oficio: string | null
          oficio_code: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      anden_de_recibo: {
        Row: {
          anden: string | null
          dock_door_id: string | null
          location_id: string | null
          oficio: string | null
          oficio_code: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      apilado_en_piso: {
        Row: {
          cases_per_pallet: number | null
          name: string | null
          niveles: number | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      area_occupancy: {
        Row: {
          code: string | null
          es_terminal: boolean | null
          is_virtual: boolean | null
          name: string | null
          ocupadas: number | null
          sacado: number | null
          total: number | null
          unidades_fuera: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      barcode_conflict: {
        Row: {
          bases: number | null
          code: string | null
          productos: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      caras_por_estrenar: {
        Row: {
          carril: string | null
          clase: string | null
          location_id: string | null
          nivel: number | null
          pick_sequence: number | null
          posicion: string | null
          product_id: string | null
          producto: string | null
          sku: string | null
          zone_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      carga_por_anden: {
        Row: {
          anden: string | null
          asignadas: number | null
          direction: Database["public"]["Enums"]["dock_direction"] | null
          en_curso: number | null
          libres: number | null
          personas: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      conteos_pendientes: {
        Row: {
          assigned_to: string | null
          carril: string | null
          created_at: string | null
          location_id: string | null
          nivel: number | null
          pick_sequence: number | null
          posicion: string | null
          producto: string | null
          sku: string | null
          status: Database["public"]["Enums"]["task_status"] | null
          task_id: string | null
          vueltas: number | null
          zona: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      criterio_de_rango: {
        Row: {
          nombre: string | null
          orden: number | null
          posiciones: number | null
          tipo: string | null
          valor: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      despacho_progreso: {
        Row: {
          anden: string | null
          code: string | null
          created_at: string | null
          customer: string | null
          entregas: string[] | null
          id: string | null
          lineas: number | null
          pedido: number | null
          pendientes: number | null
          status: Database["public"]["Enums"]["order_status"] | null
          surtido: number | null
          transporte: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      destino_de_posicion: {
        Row: {
          area_code: string | null
          code: string | null
          detalle: string | null
          guarda_producto: boolean | null
          name: string | null
          sort_order: number | null
          usage_code: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      disponibles: {
        Row: {
          alcance: number | null
          anden: string | null
          anden_lado: Database["public"]["Enums"]["dock_direction"] | null
          disponible: boolean | null
          equipo: string | null
          full_name: string | null
          id: string | null
          pause_note: string | null
          rol_trabajo: Database["public"]["Enums"]["user_role"] | null
          role: Database["public"]["Enums"]["user_role"] | null
          roles_extra: Database["public"]["Enums"]["user_role"][] | null
          started_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      en_calidad: {
        Row: {
          desde: string | null
          expiry_date: string | null
          lot: string | null
          matricula: string | null
          nota: string | null
          posicion: string | null
          producto: string | null
          qty_base: number | null
          quien: string | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      en_la_jaula: {
        Row: {
          camion: string | null
          destino: string | null
          dias: number | null
          expiry_date: string | null
          id: string | null
          jaula: string | null
          lleva_mucho: boolean | null
          lot: string | null
          motivo: string | null
          motivo_code: string | null
          nota: string | null
          origen_adivinado: boolean | null
          por_caja: number | null
          producto: string | null
          qty_base: number | null
          queda: number | null
          registrada_at: string | null
          registrada_por: string | null
          sku: string | null
          ya_salio: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      estiba_vs_capacidad: {
        Row: {
          estiba_mas_pesada_kg: number | null
          kind: Database["public"]["Enums"]["zone_type"] | null
          limite_kg: number | null
          no_caben: number | null
          productos: number | null
          zona: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      etiqueta_de_pallet: {
        Row: {
          expiry_date: string | null
          lot: string | null
          lpn_id: string | null
          matricula: string | null
          por_caja: number | null
          producto: string | null
          qty_base: number | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      guardado_sin_hacer: {
        Row: {
          desde: string | null
          donde: string | null
          expiry_date: string | null
          lot: string | null
          matricula: string | null
          producto: string | null
          qty_base: number | null
          razon: string | null
          sku: string | null
          task_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      inbound_detail: {
        Row: {
          base_code: string | null
          destino: string | null
          doc_id: string | null
          expiry_date: string | null
          id: string | null
          lot: string | null
          name: string | null
          pallet_code: string | null
          pedido: string | null
          product_id: string | null
          qty_cases: number | null
          received_at: string | null
          received_cases: number | null
          received_lpn_id: string | null
          sku: string | null
          tipo_caja: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "inbound_pallet_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_doc"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "inbound_progress"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_doc_id_fkey"
            columns: ["doc_id"]
            isOneToOne: false
            referencedRelation: "ingreso_abierto"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_lpn_id_fkey"
            columns: ["received_lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_lpn_id_fkey"
            columns: ["received_lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "inbound_pallet_received_lpn_id_fkey"
            columns: ["received_lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
        ]
      }
      inbound_progress: {
        Row: {
          anden: string | null
          cajas: number | null
          cajas_sap: number | null
          entrega: string | null
          esperado_cajas: number | null
          esperado_lineas: number | null
          id: string | null
          materiales: number | null
          nota: string | null
          origin_plant: string | null
          pallets: number | null
          pedido: string | null
          planned_at: string | null
          recibidos: number | null
          sin_aviso: boolean | null
          status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      inexactitud: {
        Row: {
          conteos: number | null
          descuadres: number | null
          pct_conteos_con_descuadre: number | null
          pct_unidades: number | null
          persona: string | null
          profile_id: string | null
          ultimo: string | null
          unidades_de_diferencia: number | null
          unidades_esperadas: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      ingreso_abierto: {
        Row: {
          cajas: number | null
          created_at: string | null
          id: string | null
          materiales: number | null
          nota: string | null
          origin_plant: string | null
          pallets: number | null
          pedido: string | null
          status: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      ingresos_abiertos: {
        Row: {
          anden: string | null
          pallets: number | null
          pedido: string | null
          recibidos: number | null
          sin_aviso: boolean | null
          ultimo: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      inventario: {
        Row: {
          area_code: string | null
          area_name: string | null
          base_code: string | null
          cajas: number | null
          disponible: number | null
          expiry_date: string | null
          id: string | null
          level: number | null
          location_code: string | null
          location_id: string | null
          lot: string | null
          lpn_code: string | null
          lpn_id: string | null
          name: string | null
          por_caja: number | null
          product_id: string | null
          qty_allocated: number | null
          qty_base: number | null
          sku: string | null
          sueltas: number | null
          zone_code: string | null
          zone_kind: Database["public"]["Enums"]["zone_type"] | null
        }
        ComputedFields: never
        Relationships: []
      }
      kpi_andenes: {
        Row: {
          dia: string | null
          lineas_chequeadas: number | null
          pallets_recibidos: number | null
          profile_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      kpi_despacho_dia: {
        Row: {
          camiones: number | null
          chequeadas: number | null
          completos: number | null
          dia: string | null
          lineas: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      kpi_dia: {
        Row: {
          cajas: number | null
          cajas_por_hora: number | null
          camiones: number | null
          chequeadas: number | null
          completos: number | null
          dia: string | null
          horas_turno: number | null
          improductivo_pct: number | null
          lineas: number | null
          personas: number | null
          precision_pct: number | null
          tareas: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      kpi_tarea: {
        Row: {
          assigned_to: string | null
          cajas: number | null
          dia: string | null
          id: string | null
          minutos: number | null
          type: Database["public"]["Enums"]["task_type"] | null
        }
        ComputedFields: never
        Relationships: []
      }
      kpi_turno_dia: {
        Row: {
          dia: string | null
          horas: number | null
          profile_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "shift_assignment_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_assignment_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      mi_trabajo: {
        Row: {
          alcance: number | null
          anden: string | null
          equipo: string | null
          flow: string | null
          pause_note: string | null
          paused_at: string | null
          profile_id: string | null
          rol_trabajo: Database["public"]["Enums"]["user_role"] | null
          started_at: string | null
          tipo_equipo: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "shift_assignment_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "disponibles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shift_assignment_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profile"
            referencedColumns: ["id"]
          },
        ]
      }
      motivo_de_desguace: {
        Row: {
          code: string | null
          description: string | null
          name: string | null
          requires_note: boolean | null
          sort_order: number | null
        }
        ComputedFields: never
        Insert: {
          code?: string | null
          description?: string | null
          name?: string | null
          requires_note?: boolean | null
          sort_order?: number | null
        }
        Update: {
          code?: string | null
          description?: string | null
          name?: string | null
          requires_note?: boolean | null
          sort_order?: number | null
        }
        Relationships: []
      }
      picking_bajo: {
        Row: {
          disponible: number | null
          ocupada_por: string | null
          pct: number | null
          por_caja: number | null
          posicion: string | null
          producto: string | null
          replenish_pct: number | null
          sacar_de: string | null
          sku: string | null
          tope: number | null
          vence_origen: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      posicion_detalle: {
        Row: {
          apartada: boolean | null
          area_code: string | null
          area_name: string | null
          code: string | null
          holds_product: boolean | null
          id: string | null
          lane_code: string | null
          level: number | null
          ocupada: boolean | null
          usage_code: string | null
          usage_name: string | null
          zone_code: string | null
          zone_kind: Database["public"]["Enums"]["zone_type"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "location_usage_code_fkey"
            columns: ["usage_code"]
            isOneToOne: false
            referencedRelation: "location_usage"
            referencedColumns: ["code"]
          },
        ]
      }
      posicion_estado: {
        Row: {
          code: string | null
          estado: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      product_readiness: {
        Row: {
          base_code: string | null
          cajas_por_pallet: number | null
          codigo_compartido: boolean | null
          codigo_sin_conflicto: boolean | null
          dun: string | null
          id: string | null
          name: string | null
          por_caja: number | null
          sector: string | null
          sin_maestro: boolean | null
          sku: string | null
          status: Database["public"]["Enums"]["product_status"] | null
          tiene_clase: boolean | null
          tiene_codigo: boolean | null
          tiene_corrugado: boolean | null
          tiene_estiba: boolean | null
          tipo_caja: string | null
          units_label: string | null
          variant: string | null
        }
        ComputedFields: never
        Insert: {
          base_code?: string | null
          cajas_por_pallet?: never
          codigo_compartido?: never
          codigo_sin_conflicto?: never
          dun?: never
          id?: string | null
          name?: string | null
          por_caja?: never
          sector?: string | null
          sin_maestro?: never
          sku?: string | null
          status?: Database["public"]["Enums"]["product_status"] | null
          tiene_clase?: never
          tiene_codigo?: never
          tiene_corrugado?: never
          tiene_estiba?: never
          tipo_caja?: never
          units_label?: string | null
          variant?: string | null
        }
        Update: {
          base_code?: string | null
          cajas_por_pallet?: never
          codigo_compartido?: never
          codigo_sin_conflicto?: never
          dun?: never
          id?: string | null
          name?: string | null
          por_caja?: never
          sector?: string | null
          sin_maestro?: never
          sku?: string | null
          status?: Database["public"]["Enums"]["product_status"] | null
          tiene_clase?: never
          tiene_codigo?: never
          tiene_corrugado?: never
          tiene_estiba?: never
          tipo_caja?: never
          units_label?: string | null
          variant?: string | null
        }
        Relationships: []
      }
      producto_abc: {
        Row: {
          cajas: number | null
          clase: string | null
          name: string | null
          pallets: number | null
          pct_acumulado: number | null
          product_id: string | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_forecast_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      productos_con_existencia: {
        Row: {
          posiciones: number | null
          product_id: string | null
          producto: string | null
          sku: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      rack_elevacion: {
        Row: {
          apartada: boolean | null
          bahia: number | null
          bastidor: number | null
          code: string | null
          expiry_date: string | null
          fondo: number | null
          lane_code: string | null
          lot: string | null
          lpn_code: string | null
          name: string | null
          nivel: number | null
          product_id: string | null
          qty_base: number | null
          sku: string | null
          status: Database["public"]["Enums"]["location_status"] | null
          usage_code: string | null
          zone_code: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "location_usage_code_fkey"
            columns: ["usage_code"]
            isOneToOne: false
            referencedRelation: "location_usage"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      reabastecimientos_pendientes: {
        Row: {
          assigned_to: string | null
          created_at: string | null
          destino: string | null
          expiry_date: string | null
          hay_en_destino: number | null
          lot: string | null
          matricula: string | null
          nivel: number | null
          origen: string | null
          pick_sequence: number | null
          por_caja: number | null
          producto: string | null
          qty_base: number | null
          sku: string | null
          status: Database["public"]["Enums"]["task_status"] | null
          task_id: string | null
          vueltas: number | null
          zona: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      recuentos: {
        Row: {
          counted_at: string | null
          diferencia: number | null
          expiry_date: string | null
          id: string | null
          lot: string | null
          note: string | null
          pallet: string | null
          persona: string | null
          por_caja: number | null
          posicion: string | null
          producto: string | null
          qty_expected: number | null
          qty_found: number | null
          sku: string | null
          task_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "guardado_sin_hacer"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "kpi_tarea"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "reabastecimientos_pendientes"
            referencedColumns: ["task_id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_queue"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "task_timing"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_count_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "trabajo_empezado"
            referencedColumns: ["task_id"]
          },
        ]
      }
      retornables: {
        Row: {
          cantidad: number | null
          code: string | null
          id: string | null
          updated_at: string | null
          usage_code: string | null
          uso: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "location_usage_code_fkey"
            columns: ["usage_code"]
            isOneToOne: false
            referencedRelation: "location_usage"
            referencedColumns: ["code"]
          },
        ]
      }
      stock_available: {
        Row: {
          expiry_date: string | null
          id: string | null
          location_id: string | null
          lot: string | null
          lpn_id: string | null
          product_id: string | null
          qty_allocated: number | null
          qty_available: number | null
          qty_base: number | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          expiry_date?: string | null
          id?: string | null
          location_id?: string | null
          lot?: string | null
          lpn_id?: string | null
          product_id?: string | null
          qty_allocated?: number | null
          qty_available?: never
          qty_base?: number | null
          updated_at?: string | null
        }
        Update: {
          expiry_date?: string | null
          id?: string | null
          location_id?: string | null
          lot?: string | null
          lpn_id?: string | null
          product_id?: string | null
          qty_allocated?: number | null
          qty_available?: never
          qty_base?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "etiqueta_de_pallet"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["lpn_id"]
          },
          {
            foreignKeyName: "stock_lpn_id_fkey"
            columns: ["lpn_id"]
            isOneToOne: false
            referencedRelation: "lpn"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
        ]
      }
      task_queue: {
        Row: {
          al_alcance: boolean | null
          created_at: string | null
          de_mi_equipo: boolean | null
          de_mi_flujo: boolean | null
          de_mi_oficio: boolean | null
          devuelta_por_mi: boolean | null
          en_mi_anden: boolean | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean | null
          id: string | null
          min_level: number | null
          priority: number | null
          product_id: string | null
          qty_base: number | null
          status: Database["public"]["Enums"]["task_status"] | null
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"] | null
        }
        ComputedFields: never
        Insert: {
          al_alcance?: never
          created_at?: string | null
          de_mi_equipo?: never
          de_mi_flujo?: never
          de_mi_oficio?: never
          devuelta_por_mi?: never
          en_mi_anden?: never
          flow?: string | null
          from_location_id?: string | null
          full_pallet?: boolean | null
          id?: string | null
          min_level?: number | null
          priority?: number | null
          product_id?: string | null
          qty_base?: number | null
          status?: Database["public"]["Enums"]["task_status"] | null
          to_location_id?: string | null
          type?: Database["public"]["Enums"]["task_type"] | null
        }
        Update: {
          al_alcance?: never
          created_at?: string | null
          de_mi_equipo?: never
          de_mi_flujo?: never
          de_mi_oficio?: never
          devuelta_por_mi?: never
          en_mi_anden?: never
          flow?: string | null
          from_location_id?: string | null
          full_pallet?: boolean | null
          id?: string | null
          min_level?: number | null
          priority?: number | null
          product_id?: string | null
          qty_base?: number | null
          status?: Database["public"]["Enums"]["task_status"] | null
          to_location_id?: string | null
          type?: Database["public"]["Enums"]["task_type"] | null
        }
        Relationships: [
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_from_location_id_fkey"
            columns: ["from_location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inbound_detail"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "product_readiness"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "productos_con_existencia"
            referencedColumns: ["product_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_carga"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "anden_de_recibo"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "conteos_pendientes"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "inventario"
            referencedColumns: ["location_id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "location"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "posicion_detalle"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "task_to_location_id_fkey"
            columns: ["to_location_id"]
            isOneToOne: false
            referencedRelation: "retornables"
            referencedColumns: ["id"]
          },
        ]
      }
      task_timing: {
        Row: {
          assigned_to: string | null
          ciclo_min: number | null
          completed_at: string | null
          created_at: string | null
          ejecucion_min: number | null
          espera_min: number | null
          id: string | null
          status: Database["public"]["Enums"]["task_status"] | null
          type: Database["public"]["Enums"]["task_type"] | null
          viaje_min: number | null
          zone_id: string | null
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          ciclo_min?: never
          completed_at?: string | null
          created_at?: string | null
          ejecucion_min?: never
          espera_min?: never
          id?: string | null
          status?: Database["public"]["Enums"]["task_status"] | null
          type?: Database["public"]["Enums"]["task_type"] | null
          viaje_min?: never
          zone_id?: string | null
        }
        Update: {
          assigned_to?: string | null
          ciclo_min?: never
          completed_at?: string | null
          created_at?: string | null
          ejecucion_min?: never
          espera_min?: never
          id?: string | null
          status?: Database["public"]["Enums"]["task_status"] | null
          type?: Database["public"]["Enums"]["task_type"] | null
          viaje_min?: never
          zone_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "task_zone_id_fkey"
            columns: ["zone_id"]
            isOneToOne: false
            referencedRelation: "zone"
            referencedColumns: ["id"]
          },
        ]
      }
      trabajo_empezado: {
        Row: {
          full_name: string | null
          lugar: string | null
          matricula: string | null
          producto: string | null
          profile_id: string | null
          sku: string | null
          started_at: string | null
          task_id: string | null
          type: Database["public"]["Enums"]["task_type"] | null
          vueltas: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      ultima_carga: {
        Row: {
          detail: Json | null
          file_name: string | null
          kind: string | null
          persona: string | null
          rows_read: number | null
          uploaded_at: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      zone_occupancy: {
        Row: {
          code: string | null
          kind: Database["public"]["Enums"]["zone_type"] | null
          ocupadas: number | null
          total: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      abrir_ingreso_sin_aviso: {
        Args: {
          p_dock_location_id?: string
          p_nota?: string
          p_origen?: string
        }
        Returns: {
          cajas_sap: number | null
          cierre_nota: string | null
          created_at: string
          dock_door_id: string | null
          entrega: string | null
          goods_issue: string | null
          id: string
          mix: string | null
          nota: string | null
          origin_plant: string | null
          pedido: string
          planned_at: string | null
          sin_aviso: boolean
          status: string
          tabulado: string | null
          transporte: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "inbound_doc"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      acta_de_ingreso: {
        Args: { p_pedido: string }
        Returns: {
          cajas_contadas: number
          cajas_hoja: number
          cerrado: boolean
          no_llegaron: number
          nota: string
          pallets: number
          pedido: string
          recibidos: number
          sin_aviso: boolean
        }[]
      }
      ajustar_aviso_reabastecimiento: {
        Args: { p_area_code: string; p_pct: number }
        Returns: {
          barcode: string | null
          code: string
          consolida_pct: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          replenish_pct: number
          short_name: string | null
          site_id: string
          type_code: string
        }
        SetofOptions: {
          from: "*"
          to: "area"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ajustar_consolidacion: {
        Args: { p_area_code: string; p_pct: number }
        Returns: {
          barcode: string | null
          code: string
          consolida_pct: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          replenish_pct: number
          short_name: string | null
          site_id: string
          type_code: string
        }
        SetofOptions: {
          from: "*"
          to: "area"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      alcance_de: { Args: { p_profile_id: string }; Returns: number }
      alcanza_el_conteo: {
        Args: {
          p_alcance: number
          p_minimo: number
          p_nivel: number
          p_rol: Database["public"]["Enums"]["user_role"]
        }
        Returns: boolean
      }
      apartar_linea: { Args: { p_order_line_id: string }; Returns: number }
      apartar_lo_que_falta: { Args: { p_order_id?: string }; Returns: number }
      apartar_un_hueco: {
        Args: {
          p_expiry?: string
          p_lot?: string
          p_max_level?: number
          p_min_level?: number
          p_product_id: string
          p_task_id: string
        }
        Returns: string
      }
      apply_stock_delta: {
        Args: {
          p_delta: number
          p_expiry: string
          p_location_id: string
          p_lot: string
          p_lpn_id: string
          p_product_id: string
        }
        Returns: undefined
      }
      aprobar_persona: {
        Args: { p_id: string; p_role: Database["public"]["Enums"]["user_role"] }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_code: string | null
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      area_de: {
        Args: { p_location_id: string }
        Returns: {
          barcode: string | null
          code: string
          consolida_pct: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          replenish_pct: number
          short_name: string | null
          site_id: string
          type_code: string
        }
        SetofOptions: {
          from: "*"
          to: "area"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      asignar_anden: {
        Args: { p_anden?: string; p_profile_id: string }
        Returns: {
          anden: string
          liberadas: number
        }[]
      }
      assign_barcode: {
        Args: {
          p_code: string
          p_packaging_code?: Database["public"]["Enums"]["packaging_code"]
          p_product_id: string
          p_symbology?: Database["public"]["Enums"]["barcode_symbology"]
        }
        Returns: {
          code: string
          created_at: string
          id: string
          is_primary: boolean
          packaging_level_id: string
          symbology: Database["public"]["Enums"]["barcode_symbology"]
          verified_at: string | null
          verified_by: string | null
        }
        SetofOptions: {
          from: "*"
          to: "barcode"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      autorizar_correos: {
        Args: { p_emails: string[]; p_nota?: string }
        Returns: number
      }
      buscar_despacho: { Args: { p_codigo: string }; Returns: string }
      buscar_hueco_otra_vez: {
        Args: { p_task_id: string }
        Returns: {
          aviso: string
          code: string
          era_la_misma: boolean
        }[]
      }
      buscar_ingreso: {
        Args: { p_pedido: string }
        Returns: {
          anden: string | null
          cajas: number | null
          cajas_sap: number | null
          entrega: string | null
          esperado_cajas: number | null
          esperado_lineas: number | null
          id: string | null
          materiales: number | null
          nota: string | null
          origin_plant: string | null
          pallets: number | null
          pedido: string | null
          planned_at: string | null
          recibidos: number | null
          sin_aviso: boolean | null
          status: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "inbound_progress"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      calidad_tiene_posiciones: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      cambiar_anden: {
        Args: { p_anden?: string }
        Returns: {
          anden: string
          liberadas: number
        }[]
      }
      cambiar_equipo: {
        Args: { p_tipo_equipo?: string }
        Returns: {
          auto_closed: boolean
          dock_door_id: string | null
          ended_at: string | null
          equipment_id: string | null
          equipment_type_code: string | null
          flow: string
          id: string
          pause_note: string | null
          paused_at: string | null
          profile_id: string
          started_at: string
          working_role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignment"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cambiar_marchamo: {
        Args: { p_nuevo: string; p_order_id: string; p_viejo: string }
        Returns: {
          en_el_camion: string
          repetido: boolean
        }[]
      }
      cambiar_marchamo_de_ingreso: {
        Args: { p_doc_id: string; p_nuevo: string; p_viejo: string }
        Returns: {
          en_el_camion: string
          repetido: boolean
        }[]
      }
      cambiar_rol: {
        Args: { p_id: string; p_role: Database["public"]["Enums"]["user_role"] }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_code: string | null
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      camion_completo: { Args: { p_order_id: string }; Returns: boolean }
      camiones_en_despacho: {
        Args: { p_anden?: string }
        Returns: {
          abrio: string
          anden: string
          chequeadas: number
          chequeo: string
          cliente: string
          code: string
          cuando: string
          entregas: string[]
          estado: string
          id: string
          lineas: number
          marchamos: number
          pendientes: number
          transporte: string
        }[]
      }
      cancelar_guardado: {
        Args: { p_razon: string; p_task_id: string }
        Returns: undefined
      }
      carga_inicial_de: {
        Args: { p_codigo: string }
        Returns: {
          cajas: number
          en_picking: boolean
          lote: string
          posicion: string
          vence: string
        }[]
      }
      cargar_despachos: {
        Args: { p_filas: Json; p_huellas?: Json }
        Returns: Json
      }
      cargar_ingresos: {
        Args: { p_filas: Json; p_huellas?: Json }
        Returns: Json
      }
      cargar_inicial: {
        Args: {
          p_codigo: string
          p_expiry: string
          p_lot: string
          p_pallet_code?: string
          p_posicion: string
          p_qty_cases: number
        }
        Returns: {
          aviso: string
          cases: number
          matricula: string
          posicion: string
          product_name: string
          sku: string
        }[]
      }
      cargar_inventario_sap: {
        Args: { p_fecha: string; p_filas: Json }
        Returns: Json
      }
      cargar_maestro: { Args: { p_datos: Json }; Returns: Json }
      cargar_pronostico: { Args: { p_filas: Json }; Returns: Json }
      cargar_salidas: {
        Args: { p_filas: Json; p_huellas?: Json }
        Returns: Json
      }
      cerrar_conteo: {
        Args: { p_task_id: string }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cerrar_ingreso: {
        Args: { p_forzar?: boolean; p_nota?: string; p_pedido: string }
        Returns: {
          cajas_sap: number | null
          cierre_nota: string | null
          created_at: string
          dock_door_id: string | null
          entrega: string | null
          goods_issue: string | null
          id: string
          mix: string | null
          nota: string | null
          origin_plant: string | null
          pedido: string
          planned_at: string | null
          sin_aviso: boolean
          status: string
          tabulado: string | null
          transporte: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "inbound_doc"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      cerrar_turno: { Args: Record<PropertyKey, never>; Returns: number }
      cerrar_turnos_vencidos: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      claim_next_task: {
        Args: {
          p_types?: Database["public"]["Enums"]["task_type"][]
          p_zone_ids?: string[]
        }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      clase_abc: { Args: { p_product_id: string }; Returns: string }
      close_task: {
        Args: {
          p_reason?: string
          p_status: Database["public"]["Enums"]["task_status"]
          p_task_id: string
        }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      completar_reabastecimiento: {
        Args: {
          p_destino: string
          p_origen: string
          p_pallet?: string
          p_task_id: string
        }
        Returns: {
          a: string
          cantidad: number
          de: string
          nombre: string
          pallet: string
          sku: string
        }[]
      }
      complete_pick: {
        Args: {
          p_barcode: string
          p_cajas: number
          p_sueltas?: number
          p_task_id: string
        }
        Returns: {
          pedido: number
          surtido: number
          texto: string
        }[]
      }
      complete_putaway: {
        Args: { p_location_code: string; p_task_id: string }
        Returns: {
          era_la_sugerida: boolean
          location_code: string
        }[]
      }
      comprobar_codigo_de_tarea: {
        Args: { p_codigo: string; p_task_id: string }
        Returns: undefined
      }
      conceder_roles: {
        Args: {
          p_id: string
          p_roles: Database["public"]["Enums"]["user_role"][]
        }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_code: string | null
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      contar_retornable: {
        Args: { p_delta: number; p_note?: string; p_posicion: string }
        Returns: {
          posicion: string
          quedan: number
          uso: string
        }[]
      }
      corregir_chequeo: {
        Args: { p_cajas: number; p_order_line_id: string }
        Returns: number
      }
      corregir_chequeo_de_producto: {
        Args: { p_order_id: string; p_sku: string; p_unidades: number }
        Returns: number
      }
      corregir_chequeo_en_unidades: {
        Args: { p_order_line_id: string; p_unidades: number }
        Returns: number
      }
      corregir_recibo: {
        Args: { p_cajas: number; p_pallet_code: string; p_pedido: string }
        Returns: number
      }
      cuantas_unidades: {
        Args: { p_cajas: number; p_product_id: string; p_sueltas: number }
        Returns: number
      }
      current_role_name: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"]
      }
      dar_de_baja: {
        Args: { p_id: string }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_code: string | null
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      de_donde_pudo_volver: {
        Args: { p_dias?: number; p_product_id: string }
        Returns: {
          camion: string
          cliente: string
          dias: number
          order_id: string
          salieron: number
          salio: string
          ya_volvieron: number
        }[]
      }
      declarar_posiciones: {
        Args: {
          p_destino: string
          p_nivel?: number
          p_patron?: string
          p_zona?: string
        }
        Returns: {
          cambiadas: number
          ya_estaban: number
        }[]
      }
      desglose: {
        Args: { p_product_id: string; p_qty: number }
        Returns: {
          cajas: number
          por_caja: number
          sueltas: number
        }[]
      }
      despachar: {
        Args: { p_forzar?: boolean; p_nota?: string; p_order_id: string }
        Returns: undefined
      }
      despacho_en_curso: { Args: Record<PropertyKey, never>; Returns: string }
      destino_valido: {
        Args: { p_codigo: string }
        Returns: {
          barcode: string
          bay: number | null
          carril: string | null
          code: string
          coord_x: number | null
          coord_y: number | null
          coord_z: number | null
          created_at: string
          depth_index: number
          dist_despacho_m: number | null
          grupo: string | null
          id: string
          kind: Database["public"]["Enums"]["location_type"]
          lane_id: string
          level: number
          max_height_mm: number | null
          max_pallets_stacked: number | null
          max_weight_kg: number | null
          pick_sequence: number | null
          reserved_by_task_id: string | null
          reserved_until: string | null
          retired_at: string | null
          status: Database["public"]["Enums"]["location_status"]
          updated_at: string
          usage_code: string
        }
        SetofOptions: {
          from: "*"
          to: "location"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      detalle_de_despacho: {
        Args: { p_order_id: string }
        Returns: {
          chequeada: boolean
          chequeo: string
          consta: boolean
          corrigio: string
          desde: string[]
          linea: number
          pedidas: number
          por_caja: number
          producto: string
          sku: string
          subieron: number
          surtidas: number
        }[]
      }
      detalle_de_ingreso: {
        Args: { p_doc_id: string }
        Returns: {
          cajas_contadas: number
          cajas_hoja: number
          destino: string
          expiry_date: string
          lot: string
          matricula: string
          no_llego: boolean
          pallet: string
          producto: string
          recibido: string
          recibio: string
          sku: string
        }[]
      }
      devolver_de_calidad: {
        Args: { p_codigo: string; p_pallet?: string }
        Returns: {
          a: string
          cantidad: number
          de: string
          matricula: string
          nombre: string
          sku: string
        }[]
      }
      devolver_tarea: {
        Args: { p_razon: string; p_task_id: string }
        Returns: undefined
      }
      dias_antes_de_vencer: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      empezar_conteo: {
        Args: { p_task_id: string }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      empezar_reabastecimiento: {
        Args: { p_origen: string; p_pallet?: string; p_task_id: string }
        Returns: {
          a: string
          cantidad: number
          de: string
          lote: string
          nombre: string
          pallet: string
          sku: string
          vence: string
        }[]
      }
      es_de_almacenaje: { Args: { p_location_id: string }; Returns: boolean }
      es_de_calidad: { Args: { p_location_id: string }; Returns: boolean }
      es_de_la_maquina: {
        Args: {
          p_full_pallet: boolean
          p_min_level: number
          p_minimo: number
          p_type: Database["public"]["Enums"]["task_type"]
        }
        Returns: boolean
      }
      es_de_mi_oficio: {
        Args: {
          p_full_pallet: boolean
          p_rol: Database["public"]["Enums"]["user_role"]
          p_type: Database["public"]["Enums"]["task_type"]
        }
        Returns: boolean
      }
      es_del_anden_de: {
        Args: {
          p_from: string
          p_profile_id: string
          p_to: string
          p_type: Database["public"]["Enums"]["task_type"]
        }
        Returns: boolean
      }
      es_rol_de_trabajo: {
        Args: { p_rol: Database["public"]["Enums"]["user_role"] }
        Returns: boolean
      }
      espera_antes_de_cerrar: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      estado_de: { Args: { p_location_ids: string[] }; Returns: string[] }
      existencia_de: {
        Args: { p_texto: string }
        Returns: {
          area_code: string | null
          area_name: string | null
          base_code: string | null
          cajas: number | null
          disponible: number | null
          expiry_date: string | null
          id: string | null
          level: number | null
          location_code: string | null
          location_id: string | null
          lot: string | null
          lpn_code: string | null
          lpn_id: string | null
          name: string | null
          por_caja: number | null
          product_id: string | null
          qty_allocated: number | null
          qty_base: number | null
          sku: string | null
          sueltas: number | null
          zone_code: string | null
          zone_kind: Database["public"]["Enums"]["zone_type"] | null
        }[]
        SetofOptions: {
          from: "*"
          to: "inventario"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      existencia_resumen: {
        Args: {
          p_clase?: string
          p_donde?: string
          p_solo?: string
          p_texto?: string
          p_vence_en?: number
          p_zona?: string
        }
        Returns: {
          apartadas: number
          clase: string
          dias: number
          disponibles: number
          lotes: number
          pallets: number
          por_caja: number
          posiciones: number
          product_id: string
          producto: string
          proximo: string
          renglones: number
          sku: string
          unidades: number
        }[]
      }
      falta_del_camion: { Args: { p_order_id: string }; Returns: number }
      faltante_de_despachos: {
        Args: Record<PropertyKey, never>
        Returns: {
          camiones: number
          falta: number
          nombre: string
          product_id: string
          sku: string
        }[]
      }
      flujo_de: { Args: { p_profile_id: string }; Returns: string }
      generate_zone_locations: {
        Args: { p_zone_code: string }
        Returns: number
      }
      grupo_del_producto: { Args: { p_product_id: string }; Returns: string }
      guardar_huellas: {
        Args: { p_fuera: string[]; p_huellas: Json; p_kind: string }
        Returns: undefined
      }
      has_role: {
        Args: { roles: Database["public"]["Enums"]["user_role"][] }
        Returns: boolean
      }
      hay_en: {
        Args: { p_texto: string }
        Returns: {
          expiry_date: string
          location_code: string
          location_id: string
          lot: string
          lpn_code: string
          lpn_id: string
          nombre: string
          product_id: string
          qty_allocated: number
          qty_base: number
          sku: string
          stock_id: string
        }[]
      }
      hermanas_del_pallet: {
        Args: { p_lpn_code: string }
        Returns: {
          lpn_code: string
          posicion: string
          product_name: string
          qty_base: number
          sku: string
        }[]
      }
      historico_de_despachos: {
        Args: {
          p_anden?: string
          p_dias?: number
          p_solo?: string
          p_texto?: string
        }
        Returns: {
          abrio: string
          anden: string
          chequeadas: number
          chequeo: string
          cliente: string
          code: string
          cuando: string
          entregas: string[]
          id: string
          lineas: number
          marchamos: string[]
          minutos: number
          nota: string
          pedidas: number
          productos: number
          renglones: number
          sin_dato: number
          subieron: number
          transporte: string
        }[]
      }
      historico_de_ingresos: {
        Args: {
          p_anden?: string
          p_dias?: number
          p_solo?: string
          p_texto?: string
        }
        Returns: {
          anden: string
          cajas_contadas: number
          cajas_hoja: number
          cajas_sap: number
          cuando: string
          entrega: string
          estado: string
          id: string
          minutos: number
          no_llegaron: number
          nota: string
          pallets: number
          pedido: string
          planta: string
          productos: number
          recibidos: number
          recibieron: string
          renglones: number
          sin_aviso: boolean
          transporte: string
        }[]
      }
      horizonte_de_vencimiento: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      hoy_de_bodega: { Args: Record<PropertyKey, never>; Returns: string }
      hueco_de_calidad: { Args: { p_product_id: string }; Returns: string }
      hueco_de_calidad_suelto: {
        Args: { p_lot: string; p_product_id: string }
        Returns: string
      }
      huellas_de: {
        Args: { p_codigos: string[]; p_kind: string }
        Returns: Json
      }
      ingreso_en_curso: { Args: Record<PropertyKey, never>; Returns: string }
      ingreso_por_codigo: { Args: { p_codigo: string }; Returns: string }
      iniciar_turno: {
        Args: {
          p_flow?: string
          p_rol?: Database["public"]["Enums"]["user_role"]
          p_tipo_equipo?: string
        }
        Returns: {
          auto_closed: boolean
          dock_door_id: string | null
          ended_at: string | null
          equipment_id: string | null
          equipment_type_code: string | null
          flow: string
          id: string
          pause_note: string | null
          paused_at: string | null
          profile_id: string
          started_at: string
          working_role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignment"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      jaula_de_devoluciones: {
        Args: Record<PropertyKey, never>
        Returns: {
          barcode: string
          bay: number | null
          carril: string | null
          code: string
          coord_x: number | null
          coord_y: number | null
          coord_z: number | null
          created_at: string
          depth_index: number
          dist_despacho_m: number | null
          grupo: string | null
          id: string
          kind: Database["public"]["Enums"]["location_type"]
          lane_id: string
          level: number
          max_height_mm: number | null
          max_pallets_stacked: number | null
          max_weight_kg: number | null
          pick_sequence: number | null
          reserved_by_task_id: string | null
          reserved_until: string | null
          retired_at: string | null
          status: Database["public"]["Enums"]["location_status"]
          updated_at: string
          usage_code: string
        }
        SetofOptions: {
          from: "*"
          to: "location"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      kpi_dias_atras: { Args: Record<PropertyKey, never>; Returns: number }
      kpi_por_persona: {
        Args: { p_desde?: string; p_hasta?: string }
        Returns: {
          cajas: number
          cajas_por_hora: number
          horas_trabajando: number
          horas_turno: number
          improductivo_pct: number
          lineas_chequeadas: number
          nombre: string
          pallets_recibidos: number
          profile_id: string
          rol: Database["public"]["Enums"]["user_role"]
          tareas: number
          turnos_calculados: number
        }[]
      }
      lanzar_conteo: {
        Args: {
          p_area?: string
          p_nivel?: number
          p_producto?: string
          p_zona?: string
        }
        Returns: {
          en_cola: number
          personas: number
          repartidas: number
          tareas: number
        }[]
      }
      lanzar_reabastecimiento: {
        Args: { p_zona?: string }
        Returns: {
          en_cola: number
          personas: number
          repartidas: number
          tareas: number
        }[]
      }
      listar_correos: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          email: string
          nota: string
          ya_registrado: boolean
        }[]
      }
      listar_personal: {
        Args: Record<PropertyKey, never>
        Returns: {
          approved_at: string
          created_at: string
          email: string
          employee_code: string
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
        }[]
      }
      llega_a_la_tarea: {
        Args: {
          p_alcance: number
          p_full_pallet: boolean
          p_min_level: number
          p_type: Database["public"]["Enums"]["task_type"]
        }
        Returns: boolean
      }
      lpn_contenido: {
        Args: { p_lpn_id: string }
        Returns: {
          code: string
          depth: number
          level: Database["public"]["Enums"]["packaging_code"]
          lpn_id: string
        }[]
      }
      manda_sobre: {
        Args: { p_role: Database["public"]["Enums"]["user_role"] }
        Returns: boolean
      }
      manda_sobre_personal: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      mandar_a_calidad: {
        Args: {
          p_cajas?: number
          p_codigo: string
          p_nota: string
          p_pallet?: string
          p_sueltas?: number
        }
        Returns: {
          a: string
          cantidad: number
          de: string
          matricula: string
          nombre: string
          sku: string
        }[]
      }
      mandar_al_desguace: {
        Args: {
          p_cajas?: number
          p_codigo: string
          p_motivo: string
          p_nota?: string
          p_pallet?: string
          p_sueltas?: number
        }
        Returns: {
          cantidad: number
          de: string
          matricula: string
          motivo: string
          nombre: string
          sku: string
        }[]
      }
      marchamo_limpio: { Args: { p_codigo: string }; Returns: string }
      marchamo_usado_en: {
        Args: { p_codigo: string; p_salvo_doc?: string; p_salvo_order?: string }
        Returns: string
      }
      marchamos_del_camion: {
        Args: { p_order_id: string }
        Returns: {
          codigo: string
          corrigio: string
          cuando: string
          puso: string
        }[]
      }
      marchamos_del_ingreso: {
        Args: { p_doc_id: string }
        Returns: {
          codigo: string
          corrigio: string
          cuando: string
          puso: string
        }[]
      }
      medianoche_de_su_dia: { Args: { p_momento: string }; Returns: string }
      nivel_a_mano: { Args: Record<PropertyKey, never>; Returns: number }
      nivel_minimo_de: { Args: { p_profile_id: string }; Returns: number }
      pallets_de_carga_inicial: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      pallets_que_caben: {
        Args: { p_location_id: string; p_product_id: string }
        Returns: number
      }
      parar_en_anden: {
        Args: { p_anden: string; p_profile_id: string; p_propio: boolean }
        Returns: {
          anden: string
          liberadas: number
        }[]
      }
      pausar_turno: {
        Args: { p_motivo?: string }
        Returns: {
          auto_closed: boolean
          dock_door_id: string | null
          ended_at: string | null
          equipment_id: string | null
          equipment_type_code: string | null
          flow: string
          id: string
          pause_note: string | null
          paused_at: string | null
          profile_id: string
          started_at: string
          working_role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignment"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      planta: { Args: Record<PropertyKey, never>; Returns: Json }
      poner_anden: {
        Args: { p_anden: string; p_order_id: string }
        Returns: undefined
      }
      poner_clase: {
        Args: {
          p_clase: Database["public"]["Enums"]["contamination_class"]
          p_product_id: string
        }
        Returns: undefined
      }
      poner_marchamo: {
        Args: { p_codigo: string; p_order_id: string }
        Returns: {
          en_el_camion: string
          repetido: boolean
        }[]
      }
      poner_marchamo_de_ingreso: {
        Args: { p_codigo: string; p_doc_id: string }
        Returns: {
          en_el_camion: string
          repetido: boolean
        }[]
      }
      por_vencer: {
        Args: { p_dias?: number }
        Returns: {
          apartadas: number
          dias: number
          expiry_date: string
          lot: string
          por_caja: number
          posiciones: string[]
          product_id: string
          producto: string
          renglones: number
          sku: string
          unidades: number
        }[]
      }
      posiciones_a_contar: {
        Args: {
          p_area?: string
          p_nivel?: number
          p_producto?: string
          p_zona?: string
        }
        Returns: {
          lane_id: string
          location_id: string
          nivel: number
          paso: number
          tramo: number
          zone_id: string
        }[]
      }
      posiciones_a_reabastecer: {
        Args: { p_zona?: string }
        Returns: {
          expiry_date: string
          location_id: string
          lot: string
          lpn_id: string
          nivel: number
          origen_id: string
          paso: number
          pct: number
          product_id: string
          qty_base: number
          zone_id: string
        }[]
      }
      posiciones_como: { Args: { p_patron: string }; Returns: string[] }
      posiciones_donde: {
        Args: { p_nivel?: number; p_patron?: string; p_zona?: string }
        Returns: string[]
      }
      post_movement: {
        Args: {
          p_desprende?: boolean
          p_device_id?: string
          p_expiry?: string
          p_from_location_id?: string
          p_idempotency_key?: string
          p_lot?: string
          p_lpn_id?: string
          p_note?: string
          p_packaging_level_id?: string
          p_product_id: string
          p_qty: number
          p_reason_code?: string
          p_task_id?: string
          p_to_location_id?: string
          p_type: Database["public"]["Enums"]["movement_type"]
        }
        Returns: number
      }
      producto_de_sap: {
        Args: { p_nombre: string; p_sku: string }
        Returns: string
      }
      producto_escaneado: {
        Args: { p_codigo: string; p_task_id: string }
        Returns: string
      }
      producto_para_recibir: {
        Args: { p_codigo: string }
        Returns: {
          case_id: string
          clase: Database["public"]["Enums"]["contamination_class"]
          name: string
          product_id: string
          requires_fefo: boolean
          sku: string
        }[]
      }
      producto_por_codigo: { Args: { p_codigo: string }; Returns: string }
      producto_por_texto: { Args: { p_texto: string }; Returns: string }
      productos_por_codigo: { Args: { p_codigo: string }; Returns: string[] }
      productos_sin_clase: {
        Args: { p_doc_id: string }
        Returns: {
          name: string
          product_id: string
          sku: string
        }[]
      }
      puede_cargar_sap: { Args: Record<PropertyKey, never>; Returns: boolean }
      puede_trabajar_como: {
        Args: { p_role: Database["public"]["Enums"]["user_role"] }
        Returns: boolean
      }
      que_hay_en: {
        Args: { p_cuadro: string }
        Returns: {
          apartada: boolean
          area: string
          caben: number
          cajas: number
          dist_despacho_m: number
          expiry_date: string
          grupo: string
          guarda: boolean
          level: number
          location_code: string
          lot: string
          lpn_code: string
          nombre: string
          qty_allocated: number
          qty_base: number
          sku: string
          usage_name: string
        }[]
      }
      quien_lo_anda_guardando: { Args: { p_lpn_id: string }; Returns: string }
      quitar_correo: { Args: { p_email: string }; Returns: string }
      quitar_marchamo: {
        Args: { p_codigo: string; p_order_id: string }
        Returns: undefined
      }
      quitar_marchamo_de_ingreso: {
        Args: { p_codigo: string; p_doc_id: string }
        Returns: undefined
      }
      reactivar_persona: {
        Args: { p_id: string }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          employee_code: string | null
          full_name: string
          id: string
          is_active: boolean
          role: Database["public"]["Enums"]["user_role"]
          roles_extra: Database["public"]["Enums"]["user_role"][]
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "profile"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reanudar_turno: {
        Args: Record<PropertyKey, never>
        Returns: {
          auto_closed: boolean
          dock_door_id: string | null
          ended_at: string | null
          equipment_id: string | null
          equipment_type_code: string | null
          flow: string
          id: string
          pause_note: string | null
          paused_at: string | null
          profile_id: string
          started_at: string
          working_role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignment"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reasignar_area: {
        Args: { p_area_code: string; p_location_ids: string[] }
        Returns: number
      }
      reasignar_area_donde: {
        Args: {
          p_area_code: string
          p_nivel?: number
          p_patron?: string
          p_zona?: string
        }
        Returns: number
      }
      reasignar_area_por_codigo: {
        Args: { p_area_code: string; p_patron: string }
        Returns: number
      }
      reasignar_uso: {
        Args: { p_location_ids: string[]; p_usage_code: string }
        Returns: number
      }
      reasignar_uso_donde: {
        Args: {
          p_nivel?: number
          p_patron?: string
          p_usage_code: string
          p_zona?: string
        }
        Returns: number
      }
      reasignar_uso_por_codigo: {
        Args: { p_patron: string; p_usage_code: string }
        Returns: number
      }
      receive_pallet: {
        Args: {
          p_cases: number
          p_dock_location_id: string
          p_expiry?: string
          p_idempotency_key?: string
          p_lot?: string
          p_lpn_code: string
          p_max_level?: number
          p_packaging_level_id: string
          p_product_id: string
        }
        Returns: {
          lpn_code: string
          lpn_id: string
          task_id: string
          to_location_code: string
          to_location_id: string
        }[]
      }
      rechazar_registro: { Args: { p_id: string }; Returns: undefined }
      recibir_del_documento: {
        Args: {
          p_barcode?: string
          p_dock_location_id: string
          p_max_level?: number
          p_pallet_code: string
          p_pedido: string
        }
        Returns: {
          cases: number
          lpn_code: string
          pallets: number
          product_name: string
          recibidos: number
          sku: string
          to_location_code: string
        }[]
      }
      recibir_mixto: {
        Args: {
          p_dock_location_id: string
          p_max_level?: number
          p_pallet_code?: string
          p_pedido: string
          p_productos: Json
        }
        Returns: {
          cases: number
          lpn_code: string
          madre: string
          pallets: number
          product_name: string
          recibidos: number
          sku: string
          to_location_code: string
        }[]
      }
      recibir_sin_aviso: {
        Args: {
          p_codigo: string
          p_dock_location_id: string
          p_expiry?: string
          p_lot?: string
          p_max_level?: number
          p_pallet_code?: string
          p_pedido: string
          p_qty_cases: number
        }
        Returns: {
          cases: number
          lpn_code: string
          pallets: number
          product_name: string
          recibidos: number
          sku: string
          to_location_code: string
        }[]
      }
      recontar: {
        Args: {
          p_cajas: number
          p_lugar: string
          p_nota?: string
          p_pallet?: string
          p_sueltas?: number
          p_task_id?: string
        }
        Returns: {
          de_donde: string
          decia: number
          decia_sueltas: number
          diferencia: number
          falta: number
          habia: number
          habia_sueltas: number
          por_caja: number
          tareas: number
        }[]
      }
      registrar_carga: {
        Args: {
          p_detail: Json
          p_file_name: string
          p_kind: string
          p_rows_read: number
        }
        Returns: undefined
      }
      registrar_devolucion: {
        Args: {
          p_cajas: number
          p_codigo: string
          p_lote?: string
          p_motivo: string
          p_nota?: string
          p_order_id?: string
          p_sueltas: number
          p_vence?: string
        }
        Returns: {
          camion: string
          cantidad: number
          de_mas: boolean
          devolucion_id: string
          jaula: string
          motivo: string
          nombre: string
          salieron: number
          sku: string
          ya_volvieron: number
        }[]
      }
      release_order: { Args: { p_order_id: string }; Returns: number }
      reloj_de_bodega: { Args: Record<PropertyKey, never>; Returns: string }
      reordenar: {
        Args: { p_destino: string; p_origen: string; p_pallet?: string }
        Returns: {
          a: string
          cantidad: number
          de: string
          nombre: string
          pallet: string
          sku: string
        }[]
      }
      reserva_de_hueco: { Args: Record<PropertyKey, never>; Returns: string }
      resolver_devolucion: {
        Args: {
          p_cajas?: number
          p_cambiar_a?: string
          p_id: string
          p_nota?: string
          p_posicion?: string
          p_sueltas?: number
        }
        Returns: {
          a: string
          cantidad: number
          destino: string
          nombre: string
          queda: number
          sku: string
        }[]
      }
      rol_asignable: {
        Args: { p_role: Database["public"]["Enums"]["user_role"] }
        Returns: boolean
      }
      rol_de_trabajo: {
        Args: { p_profile_id: string }
        Returns: Database["public"]["Enums"]["user_role"]
      }
      roles_de_la_sesion: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["user_role"][]
      }
      soltar_el_guardado: {
        Args: { p_lpn_id: string; p_razon: string }
        Returns: number
      }
      soltar_lo_de: { Args: { p_profile_id: string }; Returns: number }
      soltar_lo_no_empezado: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      soltar_tareas_del_turno: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      start_pick: {
        Args: { p_location_code: string; p_task_id: string }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      start_putaway: {
        Args: { p_lpn_code: string; p_task_id: string }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      start_task: {
        Args: { p_task_id: string }
        Returns: {
          assigned_at: string | null
          assigned_to: string | null
          closed_reason: string | null
          completed_at: string | null
          created_at: string
          expiry_date: string | null
          flow: string | null
          from_location_id: string | null
          full_pallet: boolean
          id: string
          lot: string | null
          lpn_id: string | null
          min_level: number | null
          packaging_level_id: string | null
          priority: number
          product_id: string | null
          qty_base: number | null
          started_at: string | null
          status: Database["public"]["Enums"]["task_status"]
          to_location_id: string | null
          type: Database["public"]["Enums"]["task_type"]
          wave_id: string | null
          zone_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "task"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      sugerir_posicion_inicial: {
        Args: { p_codigo: string; p_expiry?: string }
        Returns: {
          code: string
          es_picking: boolean
          location_id: string
        }[]
      }
      suggest_putaway_location: {
        Args: {
          p_expiry?: string
          p_lot?: string
          p_max_level?: number
          p_min_level?: number
          p_product_id: string
        }
        Returns: string
      }
      surtido_de_linea: { Args: { p_order_line_id: string }; Returns: number }
      tareas_de: {
        Args: { p_rol: Database["public"]["Enums"]["user_role"] }
        Returns: Database["public"]["Enums"]["task_type"][]
      }
      texto_cajas: {
        Args: { p_por_caja: number; p_qty: number }
        Returns: string
      }
      tope_de_turno: { Args: Record<PropertyKey, never>; Returns: string }
      trabajar_como: {
        Args: {
          p_rol: Database["public"]["Enums"]["user_role"]
          p_tipo_equipo?: string
        }
        Returns: {
          auto_closed: boolean
          dock_door_id: string | null
          ended_at: string | null
          equipment_id: string | null
          equipment_type_code: string | null
          flow: string
          id: string
          pause_note: string | null
          paused_at: string | null
          profile_id: string
          started_at: string
          working_role: Database["public"]["Enums"]["user_role"] | null
        }
        SetofOptions: {
          from: "*"
          to: "shift_assignment"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ultima_senal_de: { Args: { p_shift_id: string }; Returns: string }
      unidades_por: { Args: { p_packaging_level_id: string }; Returns: number }
      vence_demasiado_pronto: { Args: { p_expiry: string }; Returns: boolean }
      verificar_linea: {
        Args: { p_codigo: string; p_order_id: string }
        Returns: {
          cajas: number
          linea: number
          nombre: string
          sku: string
          ya_estaba: boolean
        }[]
      }
      verify_ledger: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_broken_id: number
        }[]
      }
      zona_del_pronostico: { Args: Record<PropertyKey, never>; Returns: string }
    }
    Enums: {
      abc_class: "A" | "B" | "C"
      barcode_symbology: "EAN13" | "EAN8" | "GTIN14" | "CODE128" | "INTERNO"
      contamination_class: "ALIMENTO" | "QUIMICO" | "AROMATICO" | "NO_ALIMENTO"
      dock_direction: "inbound" | "outbound" | "both"
      location_status: "available" | "occupied" | "blocked" | "damaged"
      location_type:
        | "floor_stack"
        | "rack_single"
        | "rack_double_deep"
        | "staging"
        | "dock"
        | "quarantine"
      lpn_status: "active" | "consumed" | "cancelled"
      movement_type:
        | "RECEIPT"
        | "PUTAWAY"
        | "PICK"
        | "MOVE"
        | "ADJUST"
        | "COUNT"
        | "SHIP"
        | "RETURN"
      order_status:
        | "DRAFT"
        | "RELEASED"
        | "PICKING"
        | "PICKED"
        | "SHIPPED"
        | "CANCELLED"
      packaging_code: "UNIT" | "INNER" | "CASE" | "LAYER" | "PALLET"
      print_status: "pendiente" | "impresa" | "fallida"
      product_status: "active" | "blocked" | "discontinued"
      reason_category:
        | "VENTA"
        | "MERMA"
        | "SINIESTRO"
        | "CALIDAD"
        | "AJUSTE"
        | "TRASLADO"
        | "DEVOLUCION"
      task_status:
        | "READY"
        | "ASSIGNED"
        | "IN_PROGRESS"
        | "DONE"
        | "CANCELLED"
        | "BLOCKED"
      task_type:
        | "PUTAWAY"
        | "PICK"
        | "REPLENISH"
        | "MOVE"
        | "COUNT"
        | "RELOCATE"
      uom_kind: "count" | "weight" | "volume" | "length"
      user_role:
        | "auxiliar"
        | "chequeador"
        | "montacargista"
        | "supervisor"
        | "inventarios"
        | "admin"
        | "solo_lectura"
        | "jefe_almacen"
      weight_category: "LIGERO" | "MEDIO" | "PESADO"
      zone_type:
        | "rack"
        | "floor"
        | "staging"
        | "dock"
        | "quarantine"
        | "returns"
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
    Enums: {
      abc_class: ["A", "B", "C"],
      barcode_symbology: ["EAN13", "EAN8", "GTIN14", "CODE128", "INTERNO"],
      contamination_class: ["ALIMENTO", "QUIMICO", "AROMATICO", "NO_ALIMENTO"],
      dock_direction: ["inbound", "outbound", "both"],
      location_status: ["available", "occupied", "blocked", "damaged"],
      location_type: [
        "floor_stack",
        "rack_single",
        "rack_double_deep",
        "staging",
        "dock",
        "quarantine",
      ],
      lpn_status: ["active", "consumed", "cancelled"],
      movement_type: [
        "RECEIPT",
        "PUTAWAY",
        "PICK",
        "MOVE",
        "ADJUST",
        "COUNT",
        "SHIP",
        "RETURN",
      ],
      order_status: [
        "DRAFT",
        "RELEASED",
        "PICKING",
        "PICKED",
        "SHIPPED",
        "CANCELLED",
      ],
      packaging_code: ["UNIT", "INNER", "CASE", "LAYER", "PALLET"],
      print_status: ["pendiente", "impresa", "fallida"],
      product_status: ["active", "blocked", "discontinued"],
      reason_category: [
        "VENTA",
        "MERMA",
        "SINIESTRO",
        "CALIDAD",
        "AJUSTE",
        "TRASLADO",
        "DEVOLUCION",
      ],
      task_status: [
        "READY",
        "ASSIGNED",
        "IN_PROGRESS",
        "DONE",
        "CANCELLED",
        "BLOCKED",
      ],
      task_type: ["PUTAWAY", "PICK", "REPLENISH", "MOVE", "COUNT", "RELOCATE"],
      uom_kind: ["count", "weight", "volume", "length"],
      user_role: [
        "auxiliar",
        "chequeador",
        "montacargista",
        "supervisor",
        "inventarios",
        "admin",
        "solo_lectura",
        "jefe_almacen",
      ],
      weight_category: ["LIGERO", "MEDIO", "PESADO"],
      zone_type: ["rack", "floor", "staging", "dock", "quarantine", "returns"],
    },
  },
} as const
