import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { botsAPI } from '@/lib/bots-api'
import {
    BarChart3,
    LineChart,
    Users,
    Settings,
    LogOut,
    Zap,
    HelpCircle,
    LifeBuoy,
    Sun,
    Moon,
    Server,
    Bot,
    Lock,
    Wallet,
    MessageCircle,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { logout, getUserRole, isWhiteLabel } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { useTheme } from '@/hooks/useTheme'
import { getEdgeStatus } from '@/lib/edge'

const TOPUP_BOT_URL = 'https://t.me/nexrapanelsbot'
const SUPPORT_URL = 'https://t.me/aria1060'

interface SidebarProps {
    onItemClick?: () => void
}

const navigationItems = [
    {
        label: 'Dashboard',
        href: '/',
        icon: BarChart3,
        roles: ['admin', 'superadmin'],
    },
    {
        label: 'Analytics',
        href: '/analytics',
        icon: LineChart,
        roles: ['admin'],
    },
    {
        label: 'گزارش درآمد',
        href: '/business',
        icon: Wallet,
        roles: ['superadmin'],
    },
    {
        label: 'Admins',
        href: '/admins',
        icon: Users,
        roles: ['superadmin'],
    },
    {
        label: 'Panels',
        href: '/panels',
        icon: Server,
        roles: ['superadmin'],
    },
    {
        label: 'Bot',
        href: '/bots',
        icon: Bot,
        roles: ['admin', 'superadmin'],
    },
    {
        label: 'Top-up bot',
        href: '/topup-bot',
        icon: Zap,
        roles: ['superadmin'],
    },
    {
        label: 'Settings',
        href: '/settings',
        icon: Settings,
        roles: ['superadmin'],
    },
    {
        label: 'راهنما',
        href: '/help',
        icon: HelpCircle,
        roles: ['admin', 'superadmin'],
    },
]

function ThemeToggleButton() {
    const { theme, toggleTheme } = useTheme()

    return (
        <Button
            variant="ghost"
            className="w-full justify-start gap-3"
            onClick={toggleTheme}
        >
            {theme === 'light' ? (
                <Moon className="h-4 w-4" />
            ) : (
                <Sun className="h-4 w-4" />
            )}
            <span>{theme === 'light' ? 'Dark Mode' : 'Light Mode'}</span>
        </Button>
    )
}

// For an admin, the Bot entry shows a lock until a bot is assigned to them.
let botAccess: Promise<boolean> | null = null
function useBotLocked(role: string | null): boolean {
    const [locked, setLocked] = useState(false)
    useEffect(() => {
        if (role !== 'admin') return
        if (!botAccess) botAccess = botsAPI.list().then((l) => l.length > 0).catch(() => true)
        let live = true
        botAccess.then((has) => live && setLocked(!has))
        return () => {
            live = false
        }
    }, [role])
    return locked
}

export function Sidebar({ onItemClick }: SidebarProps) {
    const location = useLocation()
    const navigate = useNavigate()
    const userRole = getUserRole()
    // A white-label panel leaves out every way back to us: Finance and Support
    // open our bot and our support account, and Bot is a product we sell.
    const whiteLabel = isWhiteLabel()
    const botLocked = useBotLocked(whiteLabel ? null : userRole)
    const [chat, setChat] = useState<{ unread: number } | null>(null)
    useEffect(() => {
        let live = true
        getEdgeStatus().then((s) => live && s?.me?.can_chat && setChat({ unread: s.unread || 0 }))
        return () => {
            live = false
        }
    }, [])

    const filteredItems = navigationItems.filter(item =>
        userRole && item.roles.includes(userRole) && !(whiteLabel && item.href === '/bots')
    )

    const handleLogout = () => {
        logout()
    }

    return (
        <div className="flex flex-col h-full">
            <nav className="flex-1 space-y-2 p-4">
                {filteredItems.map((item) => {
                    const Icon = item.icon
                    const isActive = location.pathname === item.href

                    return (
                        <Button
                            key={item.href}
                            variant={isActive ? 'default' : 'ghost'}
                            className={cn(
                                'w-full justify-start gap-3 font-bold',
                                isActive && 'bg-primary shadow-none hover:translate-y-0'
                            )}
                            onClick={() => {
                                navigate(item.href)
                                onItemClick?.()
                            }}
                        >
                            <Icon className="h-4 w-4" />
                            <span>{item.label}</span>
                            {item.href === '/bots' && botLocked && <Lock className="mr-auto h-3.5 w-3.5 opacity-60" />}
                        </Button>
                    )
                })}
            </nav>

            <div className="border-t p-4 space-y-2">
                {/* Only behind the edge on the server inside Iran. */}
                {chat && (
                    <Button
                        variant="ghost"
                        className="w-full justify-start gap-3 font-bold"
                        onClick={() => {
                            navigate('/chat')
                            onItemClick?.()
                        }}
                    >
                        <MessageCircle className="h-4 w-4" />
                        <span>{userRole === 'superadmin' ? 'پیام‌های همکاران' : 'چت با پشتیبانی'}</span>
                        {chat.unread > 0 && (
                            <span className="mr-auto min-w-[20px] rounded-full bg-[hsl(var(--brand-blue))] px-1.5 text-center text-[11px] font-black leading-5 text-white">
                                {chat.unread.toLocaleString('fa-IR')}
                            </span>
                        )}
                    </Button>
                )}
                <ThemeToggleButton />

                {!whiteLabel && (<>
                {/* Straight to the bot rather than a dialog explaining there is
                    one — topping up is the only thing this ever led to. */}
                <a
                    href={TOPUP_BOT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onItemClick}
                    className={cn(buttonVariants({ variant: 'ghost' }), 'w-full justify-start gap-3')}
                >
                    <Zap className="h-4 w-4" />
                    <span>Finance</span>
                </a>

                <a
                    href={SUPPORT_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={onItemClick}
                    className={cn(buttonVariants({ variant: 'ghost' }), 'w-full justify-start gap-3')}
                >
                    <LifeBuoy className="h-4 w-4" />
                    <span>Support</span>
                </a>
                </>)}

                <Button
                    variant="ghost"
                    className="w-full justify-start gap-3 text-destructive hover:text-destructive"
                    onClick={handleLogout}
                >
                    <LogOut className="h-4 w-4" />
                    <span>Logout</span>
                </Button>
            </div>
        </div>
    )
}
