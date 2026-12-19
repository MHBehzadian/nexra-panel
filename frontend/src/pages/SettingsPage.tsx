import { useEffect, useState } from 'react'
import {
    Download,
    Upload,
    FileText,
    Bell,
    Trash2,
    Database,
    RotateCcw,
    Eye,
    Plus,
    Image as ImageIcon,
    Send,
    Save,
    Loader2,
    PartyPopper,
} from 'lucide-react'
import { superadminAPI, settingsAPI, getLogoUrl, type PanelSettings } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog'
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { NodeNamesCard } from './components/NodeNamesCard'
import { festivalBannerUrl, setFestival } from '@/lib/festival'
import { setYalda } from '@/lib/yalda'
import { Pomegranate } from '@/components/yalda/Pomegranate'

interface NewsItem {
    id: number
    message: string | null
    created_at: string
    has_banner: boolean
}

// The festival's end is entered in Tehran time, whatever time zone the
// browser is in. Iran has kept a fixed UTC+03:30 since it dropped daylight
// saving in 2022, so a fixed offset is exact.
const TEHRAN_OFFSET = '+03:30'
const TEHRAN_OFFSET_MS = (3 * 60 + 30) * 60 * 1000

/** An ISO time as the value a datetime-local input takes, in Tehran time. */
function toTehranInput(iso: string | undefined): string {
    if (!iso) return ''
    const t = Date.parse(iso)
    if (isNaN(t)) return ''
    // Shift to Tehran wall-clock time and read it back with the UTC getters.
    return new Date(t + TEHRAN_OFFSET_MS).toISOString().slice(0, 16)
}

/** A datetime-local value, read as Tehran time, as an ISO time. */
function fromTehranInput(value: string): string {
    if (!value) return ''
    return `${value.length === 16 ? value + ':00' : value}${TEHRAN_OFFSET}`
}

/** The same moment for people to read: "28 Nov 2026, 23:59 (Tehran)". */
function tehranLabel(value: string): string {
    const t = Date.parse(fromTehranInput(value))
    if (isNaN(t)) return ''
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Tehran',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(t) + ' (Tehran)'
}

export function SettingsPage() {
    const [logs, setLogs] = useState<string[]>([])
    const [logsLoading, setLogsLoading] = useState(false)
    const [backupLoading, setBackupLoading] = useState(false)
    const [restoreLoading, setRestoreLoading] = useState(false)
    const [showLogsModal, setShowLogsModal] = useState(false)

    // News state
    const [news, setNews] = useState<NewsItem[]>([])
    const [newsLoading, setNewsLoading] = useState(false)
    const [newNewsMessage, setNewNewsMessage] = useState('')
    const [newNewsBanner, setNewNewsBanner] = useState<File | null>(null)
    const [newNewsBannerPreview, setNewNewsBannerPreview] = useState<string | null>(null)
    const [addingNews, setAddingNews] = useState(false)
    const [newsToDelete, setNewsToDelete] = useState<number | null>(null)
    const [deletingNews, setDeletingNews] = useState(false)
    const [showNewsDialog, setShowNewsDialog] = useState(false)
    const [showAddNewsDialog, setShowAddNewsDialog] = useState(false)

    // Settings (branding + telegram backup)
    const [settings, setSettings] = useState<PanelSettings | null>(null)
    const [savingSettings, setSavingSettings] = useState(false)
    const [uploadingLogo, setUploadingLogo] = useState(false)
    const [testingTelegram, setTestingTelegram] = useState(false)
    const [logoVersion, setLogoVersion] = useState(0)

    // Yalda night
    const [yaldaOn, setYaldaOn] = useState(false)
    const [yaldaEnd, setYaldaEnd] = useState('')
    const [savingYalda, setSavingYalda] = useState(false)

    // Black Friday festival
    const [festivalOn, setFestivalOn] = useState(false)
    const [festivalEnd, setFestivalEnd] = useState('')
    const [savingFestival, setSavingFestival] = useState(false)
    const [uploadingFestivalBanner, setUploadingFestivalBanner] = useState(false)
    const [festivalBannerVersion, setFestivalBannerVersion] = useState(() => Date.now())

    useEffect(() => {
        fetchNews()
        fetchSettings()
    }, [])

    const fetchSettings = async () => {
        try {
            const data = await settingsAPI.getSettings()
            setSettings(data)
            setFestivalOn(!!data.festival_enabled)
            setFestivalEnd(toTehranInput(data.festival_ends_at))
            setYaldaOn(!!data.yalda_enabled)
            setYaldaEnd(toTehranInput(data.yalda_ends_at))
        } catch (err: any) {
            console.error('Failed to fetch settings:', err)
        }
    }

    // Hands the panel the new festival state straight away, so this tab
    // changes look without waiting for a reload.
    const refreshFestival = async () => {
        try {
            setFestival((await settingsAPI.getBranding()).festival)
        } catch {
            // The next page load picks it up.
        }
    }

    const handleSaveYalda = async () => {
        try {
            setSavingYalda(true)
            await settingsAPI.updateSettings({
                yalda_enabled: yaldaOn,
                yalda_ends_at: fromTehranInput(yaldaEnd),
            })
            try {
                setYalda((await settingsAPI.getBranding()).yalda)
            } catch {
                // The panel picks it up on its next load.
            }
            alert(yaldaOn ? 'Yalda is on' : 'Yalda is off')
        } catch (err: any) {
            alert(err?.message || 'Failed to save Yalda')
        } finally {
            setSavingYalda(false)
        }
    }

    const handleSaveFestival = async () => {
        if (festivalOn && !festivalEnd) {
            alert('Set when the festival ends: the countdown counts down to it.')
            return
        }
        try {
            setSavingFestival(true)
            const data = await settingsAPI.updateSettings({
                festival_enabled: festivalOn,
                festival_ends_at: fromTehranInput(festivalEnd),
            })
            setSettings(data)
            await refreshFestival()
            alert(festivalOn ? 'Festival is on' : 'Festival is off')
        } catch (err: any) {
            alert(err?.message || 'Failed to save the festival')
        } finally {
            setSavingFestival(false)
        }
    }

    const handleFestivalBannerUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) return
        try {
            setUploadingFestivalBanner(true)
            await settingsAPI.uploadFestivalBanner(file)
            setFestivalBannerVersion(Date.now())
            await fetchSettings()
            await refreshFestival()
        } catch (err: any) {
            alert(err?.message || 'Failed to upload banner')
        } finally {
            setUploadingFestivalBanner(false)
            event.target.value = ''
        }
    }

    const handleFestivalBannerDelete = async () => {
        if (!confirm('Remove the festival banner?')) return
        try {
            await settingsAPI.deleteFestivalBanner()
            await fetchSettings()
            await refreshFestival()
        } catch (err: any) {
            alert(err?.message || 'Failed to remove banner')
        }
    }

    const handleSaveSettings = async () => {
        if (!settings) return
        try {
            setSavingSettings(true)
            const data = await settingsAPI.updateSettings({
                login_title: settings.login_title,
                telegram_bot_token: settings.telegram_bot_token,
                telegram_chat_id: settings.telegram_chat_id,
                backup_enabled: settings.backup_enabled,
                backup_interval_hours: Number(settings.backup_interval_hours) || 6,
                agent_base_url: settings.agent_base_url?.trim() ?? '',
            })
            setSettings(data)
            alert('Settings saved successfully')
        } catch (err: any) {
            alert(err?.message || 'Failed to save settings')
        } finally {
            setSavingSettings(false)
        }
    }

    const handleLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) return
        try {
            setUploadingLogo(true)
            await settingsAPI.uploadLogo(file)
            setLogoVersion((v) => v + 1)
            await fetchSettings()
            alert('Logo updated successfully')
        } catch (err: any) {
            alert(err?.message || 'Failed to upload logo')
        } finally {
            setUploadingLogo(false)
            event.target.value = ''
        }
    }

    const handleTestTelegram = async () => {
        try {
            setTestingTelegram(true)
            const message = await settingsAPI.testTelegram()
            alert(message)
        } catch (err: any) {
            alert(err?.message || 'Failed to send test backup')
        } finally {
            setTestingTelegram(false)
        }
    }

    const fetchNews = async () => {
        try {
            setNewsLoading(true)
            const newsData = await superadminAPI.getNews()
            setNews(newsData)
        } catch (err: any) {
            console.error('Failed to fetch news:', err)
            alert(err?.message || 'Failed to fetch news')
        } finally {
            setNewsLoading(false)
        }
    }

    const fetchLogs = async () => {
        try {
            setLogsLoading(true)
            const logsData = await superadminAPI.getLogs()
            setLogs(logsData)
        } catch (err: any) {
            console.error('Failed to fetch logs:', err)
            alert(err?.message || 'Failed to fetch logs')
        } finally {
            setLogsLoading(false)
        }
    }

    const handleDownloadBackup = async () => {
        try {
            setBackupLoading(true)
            const blob = await superadminAPI.downloadBackup()
            const url = window.URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = `backup-${new Date().toISOString().split('T')[0]}.db`
            document.body.appendChild(a)
            a.click()
            window.URL.revokeObjectURL(url)
            document.body.removeChild(a)
        } catch (err: any) {
            console.error('Failed to download backup:', err)
            alert(err?.message || 'Failed to download backup')
        } finally {
            setBackupLoading(false)
        }
    }

    const handleRestoreBackup = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        if (!file) return

        try {
            setRestoreLoading(true)
            const message = await superadminAPI.restoreBackup(file)
            alert(message)
        } catch (err: any) {
            console.error('Failed to restore backup:', err)
            alert(err?.message || 'Failed to restore backup')
        } finally {
            setRestoreLoading(false)
            event.target.value = ''
        }
    }

    const handleAddNews = async () => {
        if (!newNewsMessage.trim() && !newNewsBanner) {
            alert('Add a message, a banner image, or both')
            return
        }

        try {
            setAddingNews(true)
            await superadminAPI.addNews(newNewsMessage, newNewsBanner)
            resetNewsForm()
            fetchNews()
        } catch (err: any) {
            console.error('Failed to add news:', err)
            alert(err?.message || 'Failed to add news')
        } finally {
            setAddingNews(false)
        }
    }

    const resetNewsForm = () => {
        setNewNewsMessage('')
        setNewNewsBanner(null)
        if (newNewsBannerPreview) URL.revokeObjectURL(newNewsBannerPreview)
        setNewNewsBannerPreview(null)
    }

    const handleNewsBannerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0] || null
        if (newNewsBannerPreview) URL.revokeObjectURL(newNewsBannerPreview)
        setNewNewsBanner(file)
        setNewNewsBannerPreview(file ? URL.createObjectURL(file) : null)
    }

    const handleDeleteNews = async () => {
        if (!newsToDelete) return

        try {
            setDeletingNews(true)
            await superadminAPI.deleteNews(newsToDelete)
            setNewsToDelete(null)
            fetchNews()
        } catch (err: any) {
            console.error('Failed to delete news:', err)
            alert(err?.message || 'Failed to delete news')
        } finally {
            setDeletingNews(false)
        }
    }

    return (
        <div className="space-y-6 p-4 md:p-6 max-w-full overflow-x-hidden">
            <div>
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Settings</h1>
                <p className="text-muted-foreground">Manage database, logs, and ...</p>
            </div>

            {/* 4 Main Boxes */}
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-2">
                {/* Backup Box */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <Database className="h-5 w-5 text-primary" />
                            Database Backup
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-muted-foreground mb-4">
                            Download a backup of the current database.
                        </p>
                        <Button
                            onClick={handleDownloadBackup}
                            disabled={backupLoading}
                            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
                        >
                            <Download className="mr-2 h-4 w-4" />
                            {backupLoading ? 'Downloading...' : 'Download Backup'}
                        </Button>
                    </CardContent>
                </Card>

                {/* Restore Box */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <RotateCcw className="h-5 w-5 text-primary" />
                            Database Restore
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-muted-foreground mb-4">
                            Restore database from a backup file.
                        </p>
                        <div className="space-y-2">
                            <Button
                                onClick={() => document.getElementById('restore-file-input')?.click()}
                                disabled={restoreLoading}
                                className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
                            >
                                <Upload className="mr-2 h-4 w-4" />
                                {restoreLoading ? 'Restoring...' : 'Select Backup File'}
                            </Button>
                            <Input
                                id="restore-file-input"
                                type="file"
                                accept=".db"
                                onChange={handleRestoreBackup}
                                disabled={restoreLoading}
                                className="hidden"
                            />
                        </div>
                    </CardContent>
                </Card>

                {/* Logs Box */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <FileText className="h-5 w-5 text-primary" />
                            Application Logs
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <p className="text-sm text-muted-foreground mb-4">
                            View the latest application logs.
                        </p>
                        <Button
                            onClick={() => {
                                fetchLogs()
                                setShowLogsModal(true)
                            }}
                            disabled={logsLoading}
                            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
                        >
                            <Eye className="mr-2 h-4 w-4" />
                            {logsLoading ? 'Loading...' : 'Show Logs'}
                        </Button>
                    </CardContent>
                </Card>

                {/* News Box */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <Bell className="h-5 w-5 text-primary" />
                            News Management
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        <p className="text-sm text-muted-foreground">
                            Manage system news and announcements.
                        </p>
                        <div className="flex gap-2">
                            <Button
                                onClick={() => {
                                    fetchNews()
                                    setShowNewsDialog(true)
                                }}
                                disabled={newsLoading}
                                className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground"
                            >
                                <Eye className="mr-2 h-4 w-4" />
                                {newsLoading ? 'Loading...' : 'Show News'}
                            </Button>
                            <Button
                                onClick={() => setShowAddNewsDialog(true)}
                                className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground"
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                Create News
                            </Button>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Branding + Telegram Backup */}
            <div className="grid gap-6 md:grid-cols-2">
                {/* Branding */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <ImageIcon className="h-5 w-5 text-primary" />
                            Login Branding
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Login page title</label>
                            <Input
                                placeholder="Nexra Panel"
                                value={settings?.login_title ?? ''}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    settings && setSettings({ ...settings, login_title: e.target.value })
                                }
                                disabled={!settings}
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Monitoring agent URL</label>
                            <Input
                                placeholder={window.location.origin + '/dashboard'}
                                value={settings?.agent_base_url ?? ''}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    settings && setSettings({ ...settings, agent_base_url: e.target.value })
                                }
                                disabled={!settings}
                            />
                            <p className="text-xs text-muted-foreground">
                                The address monitored servers send their metrics to, used in the
                                install command. Leave empty to use whichever domain you opened the
                                panel on — set it when one of your domains is reachable from those
                                servers and another isn't.
                            </p>
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Login logo</label>
                            <div className="flex items-center gap-3 flex-wrap">
                                {settings?.has_logo && (
                                    <img
                                        src={getLogoUrl(true) + '&v=' + logoVersion}
                                        alt="logo"
                                        className="h-12 w-auto rounded border bg-muted p-1"
                                    />
                                )}
                                <Button
                                    onClick={() => document.getElementById('logo-file-input')?.click()}
                                    disabled={uploadingLogo}
                                    variant="outline"
                                >
                                    <Upload className="mr-2 h-4 w-4" />
                                    {uploadingLogo ? 'Uploading...' : 'Upload Logo'}
                                </Button>
                                <Input
                                    id="logo-file-input"
                                    type="file"
                                    accept="image/*"
                                    onChange={handleLogoUpload}
                                    className="hidden"
                                />
                            </div>
                            <p className="text-xs text-muted-foreground">
                                PNG/JPG. Shown on the login page.
                            </p>
                        </div>
                    </CardContent>
                </Card>

                {/* Telegram Backup */}
                <Card>
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                            <Send className="h-5 w-5 text-primary" />
                            Telegram Backup
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <label className="flex items-center gap-2 text-sm font-medium">
                            <input
                                type="checkbox"
                                className="h-4 w-4"
                                checked={!!settings?.backup_enabled}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    settings && setSettings({ ...settings, backup_enabled: e.target.checked })
                                }
                            />
                            Enable automatic backup
                        </label>
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Bot token</label>
                            <Input
                                placeholder="123456:ABC-DEF..."
                                value={settings?.telegram_bot_token ?? ''}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    settings && setSettings({ ...settings, telegram_bot_token: e.target.value })
                                }
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Chat ID (numeric)</label>
                            <Input
                                placeholder="123456789"
                                value={settings?.telegram_chat_id ?? ''}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    settings && setSettings({ ...settings, telegram_chat_id: e.target.value })
                                }
                            />
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Interval (hours)</label>
                            <Input
                                type="number"
                                min={1}
                                value={settings?.backup_interval_hours ?? 6}
                                onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                    settings && setSettings({ ...settings, backup_interval_hours: Number(e.target.value) })
                                }
                            />
                        </div>
                        <Button
                            onClick={handleTestTelegram}
                            disabled={testingTelegram}
                            variant="outline"
                            className="w-full"
                        >
                            <Send className="mr-2 h-4 w-4" />
                            {testingTelegram ? 'Sending...' : 'Send test backup now'}
                        </Button>
                    </CardContent>
                </Card>
            </div>

            <div className="flex justify-end">
                <Button
                    onClick={handleSaveSettings}
                    disabled={savingSettings || !settings}
                    className="bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                    {savingSettings ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                        <Save className="mr-2 h-4 w-4" />
                    )}
                    {savingSettings ? 'Saving...' : 'Save Settings'}
                </Button>
            </div>

            {/* Yalda night */}
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Pomegranate className="h-5 w-5" />
                        Yalda Night
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                        While it is on, a small pomegranate sits on the login logo, beside the
                        dashboard's title and in the browser tab. Nothing else changes. It switches
                        itself off when the end time passes.
                    </p>
                    <label className="flex items-center gap-2 text-sm font-medium">
                        <input
                            type="checkbox"
                            className="h-4 w-4"
                            checked={yaldaOn}
                            onChange={(e) => setYaldaOn(e.target.checked)}
                            disabled={!settings}
                        />
                        Yalda is on
                    </label>
                    <div className="space-y-2 md:max-w-sm">
                        <label className="text-sm font-medium">Ends at (Tehran time)</label>
                        <Input
                            type="datetime-local"
                            value={yaldaEnd}
                            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setYaldaEnd(e.target.value)}
                            disabled={!settings}
                        />
                        {yaldaEnd && (
                            <p className="text-xs font-medium" dir="ltr">Ends: {tehranLabel(yaldaEnd)}</p>
                        )}
                    </div>
                    <Button
                        onClick={handleSaveYalda}
                        disabled={savingYalda || !settings}
                        className="bg-primary hover:bg-primary/90 text-primary-foreground"
                    >
                        {savingYalda ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                        {savingYalda ? 'Saving...' : 'Save Yalda'}
                    </Button>
                </CardContent>
            </Card>

            {/* Black Friday festival */}
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <PartyPopper className="h-5 w-5 text-primary" />
                        Black Friday Festival
                    </CardTitle>
                </CardHeader>
                <CardContent className="space-y-5">
                    <p className="text-sm text-muted-foreground">
                        While it is on, the login page turns black, the panel takes red accents
                        (light by default; switching to dark gives the black and red look), and the
                        dashboard shows a
                        countdown slider in place of the news. It switches itself off when the end
                        time passes.
                    </p>
                    <div className="grid gap-5 md:grid-cols-2">
                        <div className="space-y-4">
                            <label className="flex items-center gap-2 text-sm font-medium">
                                <input
                                    type="checkbox"
                                    className="h-4 w-4"
                                    checked={festivalOn}
                                    onChange={(e) => setFestivalOn(e.target.checked)}
                                    disabled={!settings}
                                />
                                Festival is on
                            </label>
                            <div className="space-y-2">
                                <label className="text-sm font-medium">Ends at (Tehran time)</label>
                                <Input
                                    type="datetime-local"
                                    value={festivalEnd}
                                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setFestivalEnd(e.target.value)}
                                    disabled={!settings}
                                />
                                <p className="text-xs text-muted-foreground">
                                    Gregorian date, Tehran time (UTC+03:30), whatever time zone
                                    this computer is in. The countdown runs to this moment.
                                    {festivalEnd && (
                                        <span className="mt-1 block font-medium text-foreground" dir="ltr">
                                            Ends: {tehranLabel(festivalEnd)}
                                        </span>
                                    )}
                                </p>
                            </div>
                            <Button
                                onClick={handleSaveFestival}
                                disabled={savingFestival || !settings}
                                className="bg-primary hover:bg-primary/90 text-primary-foreground"
                            >
                                {savingFestival ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                                {savingFestival ? 'Saving...' : 'Save Festival'}
                            </Button>
                        </div>
                        <div className="space-y-2">
                            <label className="text-sm font-medium">Second slide (optional)</label>
                            {settings?.has_festival_banner ? (
                                <img
                                    src={festivalBannerUrl(festivalBannerVersion)}
                                    alt="Festival banner"
                                    className="h-28 w-full rounded-lg border object-cover"
                                />
                            ) : (
                                <div className="flex h-28 w-full items-center justify-center rounded-lg border border-dashed text-xs text-muted-foreground">
                                    No banner: the slider shows only the countdown
                                </div>
                            )}
                            <div className="flex gap-2">
                                <Button
                                    onClick={() => document.getElementById('festival-banner-input')?.click()}
                                    disabled={uploadingFestivalBanner}
                                    variant="outline"
                                    className="flex-1"
                                >
                                    <Upload className="mr-2 h-4 w-4" />
                                    {uploadingFestivalBanner ? 'Uploading...' : settings?.has_festival_banner ? 'Replace' : 'Upload'}
                                </Button>
                                {settings?.has_festival_banner && (
                                    <Button variant="outline" onClick={handleFestivalBannerDelete}>
                                        <Trash2 className="h-4 w-4 text-destructive" />
                                    </Button>
                                )}
                                <Input
                                    id="festival-banner-input"
                                    type="file"
                                    accept="image/*"
                                    onChange={handleFestivalBannerUpload}
                                    className="hidden"
                                />
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Wide image, about 4:1 (e.g. 1600×400). Shown cropped to the slider's frame.
                            </p>
                        </div>
                    </div>
                </CardContent>
            </Card>

            <NodeNamesCard />

            {/* Logs Modal */}
            <Dialog open={showLogsModal} onOpenChange={setShowLogsModal}>
                <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Application Logs</DialogTitle>
                        <DialogDescription>
                            Latest 10 application logs
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        <Button
                            onClick={fetchLogs}
                            disabled={logsLoading}
                            size="sm"
                            className="w-full bg-primary hover:bg-primary/90 text-primary-foreground"
                        >
                            <RotateCcw className="mr-2 h-4 w-4" />
                            {logsLoading ? 'Refreshing...' : 'Refresh Logs'}
                        </Button>
                        <div className="bg-muted p-4 rounded-md max-h-96 overflow-y-auto border">
                            {logs.length > 0 ? (
                                <pre className="text-xs whitespace-pre-wrap font-mono">
                                    {logs.join('\n')}
                                </pre>
                            ) : (
                                <p className="text-sm text-muted-foreground">No logs available</p>
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* News Display Modal */}
            <Dialog open={showNewsDialog} onOpenChange={setShowNewsDialog}>
                <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Current News</DialogTitle>
                        <DialogDescription>
                            All system announcements
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3">
                        {news.length > 0 ? (
                            <div className="space-y-2 max-h-96 overflow-y-auto">
                                {news.map((item) => (
                                    <div
                                        key={item.id}
                                        className="p-3 bg-muted rounded-md border flex items-start justify-between gap-3"
                                    >
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2">
                                                {item.has_banner && (
                                                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                                                        <ImageIcon className="h-3 w-3" />
                                                        Banner
                                                    </span>
                                                )}
                                                {item.message && (
                                                    <p className="text-sm break-words">{item.message}</p>
                                                )}
                                            </div>
                                            <p className="text-xs text-muted-foreground mt-1">
                                                {new Date(item.created_at).toLocaleString()}
                                            </p>
                                        </div>
                                        <Button
                                            onClick={() => setNewsToDelete(item.id)}
                                            size="sm"
                                            variant="ghost"
                                            className="shrink-0 hover:bg-destructive/10">
                                            <Trash2 className="h-4 w-4 text-red-600" />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-muted-foreground text-center py-4">
                                No news available
                            </p>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            {/* Add News Modal */}
            <Dialog open={showAddNewsDialog} onOpenChange={setShowAddNewsDialog}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>Create News</DialogTitle>
                        <DialogDescription>
                            Add a new system announcement
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div>
                            <label className="text-sm font-medium">Message (optional if a banner is attached)</label>
                            <Textarea
                                placeholder="Enter news message..."
                                value={newNewsMessage}
                                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNewNewsMessage(e.target.value)}
                                className="mt-2 min-h-[100px]"
                                disabled={addingNews}
                            />
                        </div>
                        <div>
                            <label className="text-sm font-medium">Banner image (optional)</label>
                            <Input
                                type="file"
                                accept="image/*"
                                onChange={handleNewsBannerChange}
                                className="mt-2"
                                disabled={addingNews}
                            />
                            {newNewsBannerPreview && (
                                <div className="mt-3 flex items-center gap-3">
                                    <img
                                        src={newNewsBannerPreview}
                                        alt="Banner preview"
                                        className="max-h-32 rounded-md border object-contain"
                                    />
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => {
                                            setNewNewsBanner(null)
                                            URL.revokeObjectURL(newNewsBannerPreview)
                                            setNewNewsBannerPreview(null)
                                        }}
                                        disabled={addingNews}
                                    >
                                        <Trash2 className="mr-1 h-4 w-4" />
                                        Remove
                                    </Button>
                                </div>
                            )}
                        </div>
                        <div className="flex gap-2 justify-end">
                            <Button
                                onClick={() => {
                                    setShowAddNewsDialog(false)
                                    resetNewsForm()
                                }}
                                variant="outline"
                                disabled={addingNews}
                            >
                                Cancel
                            </Button>
                            <Button
                                onClick={handleAddNews}
                                disabled={addingNews || (!newNewsMessage.trim() && !newNewsBanner)}
                                className="bg-primary hover:bg-primary/90 text-primary-foreground"
                            >
                                <Plus className="mr-2 h-4 w-4" />
                                {addingNews ? 'Creating...' : 'Create News'}
                            </Button>
                        </div>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Delete News Confirmation Dialog */}
            <AlertDialog open={!!newsToDelete} onOpenChange={() => newsToDelete && setNewsToDelete(null)}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete News</AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete this news? This action cannot be undone.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="flex justify-end gap-3">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDeleteNews}
                            disabled={deletingNews}
                            className="bg-red-600 hover:bg-red-700 text-white">
                            <Trash2 className="mr-2 h-4 w-4" />
                            {deletingNews ? 'Deleting...' : 'Delete'}
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog >
        </div >
    )
}