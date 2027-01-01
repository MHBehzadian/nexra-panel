import { z } from 'zod'

// Auth Types
export interface DecodedToken {
    sub: string
    role: 'admin' | 'superadmin'
    panel: string
    exp: number
    // Admins only: a reseller's panel that must show nothing of Nexra.
    white_label?: boolean
    // Issued by the edge to an admin the panel has locked: the chat only.
    chat_only?: boolean
}

// Login Form
export const loginSchema = z.object({
    username: z
        .string()
        .min(1, 'Username is required')
        .min(3, 'Username must be at least 3 characters')
        .max(50, 'Username must be less than 50 characters'),
    password: z
        .string()
        .min(1, 'Password is required')
        .min(4, 'Password must be at least 4 characters')
        .max(100, 'Password must be less than 100 characters'),
})

export type LoginFormData = z.infer<typeof loginSchema>

// Admin Form
export const adminSchema = z.object({
    username: z
        .string()
        .min(1, 'Username is required')
        .min(3, 'Username must be at least 3 characters')
        .max(50, 'Username must be less than 50 characters'),

    password: z.string()
    .optional()
    .refine(
        (val) => val === undefined || val === '' || val.length >= 4,
        { message: "Password must be at least 4 characters" }
    )
    .refine(
        (val) => val === undefined || val === '' || val.length <= 100,
        { message: "Password must be less than 100 characters" }
    ),

    panel: z
        .string()
        .min(1, 'Panel selection is required'),

    inbound_id: z
        .string()
        .regex(
            /^(\d+(,\d+)*)?$/,
            'Inbound IDs must be like: 1,2,3'
        )
        .optional()
        .nullable(),

    marzban_inbounds: z
        .string()
        .optional()
        .nullable(),

    marzban_password: z
        .string()
        .optional()
        .nullable(),

    flow: z
        .string()
        .optional()
        .nullable(),

    // May be negative: users made in Marzban outside Nexra are charged even
    // with no traffic left, and the edit form must still save such an admin.
    traffic: z
        .number()
        .default(0),

    update_return_traffic: z
        .boolean()
        .default(true),

    delete_return_traffic: z
        .boolean()
        .default(true),

    is_active: z
        .boolean()
        .default(true),

    expiry_date: z
        .union([z.string(), z.number()])
        .nullable()
        .optional(),

    telegram_id: z
        .union([z.number(), z.null()])
        .optional(),

    white_label: z
        .boolean()
        .default(false),

    can_create_subpanels: z
        .boolean()
        .default(false),
})
    .superRefine((val, ctx) => {
        // If panel is 3x-ui, flow must be provided (not null/empty)
        if (val.panel === '3x-ui') {
            const f = val.flow
            if (f === null || f === undefined || String(f).trim() === '') {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Flow is required for 3x-ui panels', path: ['flow'] })
            }
        }
    })

export type AdminFormData = z.infer<typeof adminSchema>

export interface AdminOutput {
    id: number
    username: string
    is_active: boolean
    panel: string
    inbound_id: string | null
    marzban_inbounds: string | null
    marzban_password: string | null
    flow?: string | null
    // What the API calls the admin's flow (3x-ui / tx-ui).
    inbound_flow?: string | null
    traffic: number
    initial_traffic: number
    update_return_traffic: boolean | false
    delete_return_traffic: boolean | false
    expiry_date: string | null
    telegram_id?: number | null
    // Set while the top-up bot has the panel locked ("unpaid" or "manual").
    suspended_reason?: string | null
    // Shows nothing of Nexra; made by a reseller for a colleague of theirs.
    white_label?: boolean
    // The panel this one was made from, when a reseller made it in the bot.
    parent_id?: number | null
    // May make panels for colleagues from the top-up bot.
    can_create_subpanels?: boolean
}

// Panel Form
export const panelSchema = z.object({
    panel_type: z
        .string()
        .min(1, 'Panel type is required')
        .default('3x-ui'),

    name: z
        .string()
        .min(1, 'Panel name is required')
        .min(3, 'Panel name must be at least 3 characters')
        .max(100, 'Panel name must be less than 100 characters'),

    url: z
        .string()
        .min(1, 'Panel URL is required')
        .url('Must be a valid URL')
        .max(500, 'URL must be less than 500 characters'),

    sub_url: z
        .string()
        .url('Must be a valid URL if provided')
        .nullable()
        .optional(),

    username: z
        .string()
        .min(1, 'Username is required')
        .min(3, 'Username must be at least 3 characters')
        .max(50, 'Username must be less than 50 characters'),

    password: z
        .string()
        .min(1, 'Password is required')
        .min(4, 'Password must be at least 4 characters')
        .max(100, 'Password must be less than 100 characters'),

    token: z
        .string()
        .optional()
        .nullable(),

    is_active: z
        .boolean()
        .default(true),
})

    .superRefine((val, ctx) => {
        if (val.panel_type === '3x-ui' || val.panel_type === 'guard') {
            const token = val.token
            if (token === undefined || token === null || String(token).trim() === '') {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Token is required for 3x-ui or guard panels',
                    path: ['token'],
                })
            } else if (typeof token === 'string' && token.length > 500) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Token must be less than 500 characters',
                    path: ['token'],
                })
            }
        }
    })

export type PanelFormData = z.infer<typeof panelSchema>

export interface PanelOutput {
    id: number
    panel_type: string
    name: string
    url: string
    is_active: boolean
}

// User Form
export const userSchema = z.object({
    email: z
        .string()
        .min(1, 'Username/Email is required')
        .max(100, 'Maximum 100 characters'),

    totalGb: z
        .number()
        .min(0.1, 'Minimum traffic is 0.1 GB')
        .max(109951.16, 'Maximum traffic is ~107 TB'),

    expiryDatetime: z
        .union([z.string(), z.number()])
        .optional()
        .nullable(),

    note: z
        .string()
        .max(500, 'Maximum 500 characters')
        .optional(),

    // Count the days from the first connection (Marzban "on hold").
    onHold: z.boolean().optional(),
})

export type UserFormData = z.infer<typeof userSchema>

export interface ClientsOutput {
    id: number
    uuid: string
    username: string
    status: boolean
    is_online: boolean
    online_at?: string | null
    data_limit: number
    used_data: number
    expiry_date: string | null
    expiry_date_unix: number | null
    sub_id?: string
    flow?: string
    // Marzban only ("" when empty); null/absent for panels without notes.
    note?: string | null
    // Marzban only: its days start at the first connection.
    on_hold?: boolean
    on_hold_days?: number | null
}

// API Response Types
export interface ResponseModel<T = any> {
    success: boolean
    message: string
    data?: T
}

export interface LoginResponse {
    access_token: string
    token_type: string
}

export interface SystemInfo {
    total_memory: number
    used_memory: number
    cpu_percent: number
    cpu_cores?: number
    disk_total: number
    disk_used: number
    swap_total?: number
    swap_used?: number
}

export type MarzbanNodeStatus = 'connected' | 'connecting' | 'error' | 'disabled' | 'unknown'

export interface MarzbanNodeUsage {
    id: number | null
    name: string
    usage: number
    /** 'connected' for the master itself (no separate connection to report). */
    status: MarzbanNodeStatus
}

export interface MarzbanOverview {
    panel: string
    period: string
    version?: string | null
    users: {
        active: number
        total: number
        /** null when the online scan failed; the rest of the payload is still valid. */
        online: number | null
    }
    traffic: {
        incoming: number
        outgoing: number
        total: number
    }
    memory: {
        used: number
        total: number
    }
    cpu: {
        usage: number
        cores: number
    }
    nodes: {
        total: number
        items: MarzbanNodeUsage[]
    }
    /**
     * Omitted entirely when the caller didn't ask for it (the silent 30s
     * poll skips it to save an extra Marzban call) - the frontend keeps
     * showing the last-known ratio in that case. null means it was asked
     * for but couldn't be computed (Marzban admin list unreachable).
     */
    admins?: {
        nexra: number
        marzban_only: number
    } | null
}

export const MARZBAN_PERIODS = ['1h', '7h', '1d', '3d', '1w', '1m', '3m'] as const
export type MarzbanPeriod = typeof MARZBAN_PERIODS[number]

export interface NewsFeedItem {
    id: number
    message: string | null
    has_banner: boolean
}

export type ServerStatus = 'connected' | 'connecting' | 'disconnected'

export interface ServerOutput {
    id: number
    name: string
    status: ServerStatus
    last_seen_at?: string | null
    cpu_percent?: number | null
    cpu_cores?: number | null
    ram_used?: number | null
    ram_total?: number | null
    swap_used?: number | null
    swap_total?: number | null
    disk_used?: number | null
    disk_total?: number | null
}

export interface ServerCreatedOutput {
    id: number
    name: string
    token: string
}

export interface DashboardData {
    remaining_traffic?: number
    initial_traffic?: number
    expiry_time?: string
    news?: NewsFeedItem[]
    sub_url?: string
    panel_type?: string
    white_label?: boolean
    users?: ClientsOutput[]
    admins?: AdminOutput[]
    panels?: PanelOutput[]
    system?: SystemInfo
}

export type AnalyticsNodePeriod = '1d' | '7d' | '30d'

export interface AdminAnalytics {
    generated_at: string
    utc_offset_minutes: number
    remaining: number
    initial: number
    usage: {
        today: number
        yesterday: number
        /** Last 24 local hours, oldest first; `label` is the local "HH:00". */
        hourly: { start: string; label: string; used: number }[]
        /** Last 7 local days, oldest first, today last. */
        daily: { start: string; date: string; used: number }[]
        /** When usage started being recorded, null before the first sync. */
        since: string | null
    }
    sales: {
        daily: { start: string; date: string; sold: number }[]
        window_days: number
        window_total: number
        per_day: number
        /** Sales of the last `tomorrow_window_hours`, as tomorrow's forecast. */
        tomorrow: number
        tomorrow_window_hours: number
        /** null when nothing was sold lately (the balance isn't running down). */
        days_left: number | null
        runs_out_at: string | null
        days_covered: number
    }
    nodes: {
        period: AnalyticsNodePeriod
        /** null when Marzban couldn't be read. */
        items: { id: number | null; name: string; used: number }[] | null
        total: number
    }
}

export interface NodeNamesPanel {
    panel_id: number
    panel_name: string
    /** false when the node list couldn't be read from Marzban. */
    reachable: boolean
    /** key is Marzban's node id, or "master"; name is '' when not renamed. */
    nodes: { key: string; marzban_name: string; name: string }[]
}

// Superadmin business report (GET /superadmin/business)
export interface BusinessMoney {
    /** What the servers carried (bytes): the cost side. */
    used: number
    /** The same with node usage coefficients applied, as users are charged: the sales side. */
    billed: number
    avg_per_day: number
    gb: number
    billed_gb: number
    revenue: number
    cost: number
    profit: number
}

export interface BusinessReport {
    generated_at: string
    panels: string[]
    days_unread: number
    /** Nodes Marzban charges at other than 1x (node_id: Marzban's id). */
    coefficients: { panel: string; node_id: number; coefficient: number }[]
    prices: { cost_per_gb: number; sell_per_gb: number }
    /** Last 30 finished local days, oldest first; `used` in bytes. */
    daily: { date: string; used: number; billed: number }[]
    /** The next 30 days on the trend, from today. */
    forecast: { date: string; used: number; billed: number }[]
    growth: {
        per_day_bytes: number
        per_day_percent: number | null
        next_vs_last_percent: number | null
    }
    last30: BusinessMoney
    next30: BusinessMoney
    monthly_average: { revenue: number; cost: number; profit: number }
    dependency: BusinessDependency
    trends: BusinessTrends
    prepaid: BusinessPrepaid
    peaks: BusinessPeaks
}

export interface BusinessTrendRow {
    name: string
    panels: string[]
    /** Bytes sold in the last 30 days / the 30 before. */
    cur: number
    prev: number
    last_sale: string | null
    /** declining: percent change and bytes lost. */
    change?: number
    lost?: number
    /** inactive: days since the last sale. */
    days?: number
}

export interface BusinessTrends {
    declining: BusinessTrendRow[]
    declining_count: number
    inactive: BusinessTrendRow[]
    inactive_count: number
    new: BusinessTrendRow[]
    new_count: number
    inactive_days: number
    drop_percent: number
    log_since: string | null
}

export interface BusinessPrepaid {
    total: number
    value_at_sell: number
    cost_to_serve: number
    /** How long the whole stock lasts at the last 30 days' sales; null if none sold. */
    days_of_cover: number | null
    holders: number
    overdrawn: number
    top: { name: string; panels: string[]; balance: number; share: number; days_left: number | null }[]
}

export interface BusinessPeaks {
    /** 7 rows (Saturday first) x 24 local hours: average bytes. */
    grid: number[][]
    weekdays: { weekday: number; avg_day: number; days: number }[]
    busiest_dates: { date: string; used: number; billed: number }[]
    weeks: number
    since: string | null
}

export interface BusinessReseller {
    /** A panel username; the person's first panel when they have several. */
    name: string
    panels: string[]
    telegram_id: number | null
    /** Net bytes sold in the window. */
    sold: number
    /** 0-100 of all that was sold. */
    share: number
    /** `sold` at the sale price per GB, toman. */
    revenue: number
}

export interface BusinessDependency {
    total_sold: number
    top: BusinessReseller[]
    others: BusinessReseller
    others_count: number
    resellers: number
    log_since: string | null
}
