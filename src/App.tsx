import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDot,
  Clock,
  HeartPulse,
  Home,
  Info,
  LayoutDashboard,
  LoaderCircle,
  Menu,
  MessageCircle,
  Phone,
  PhoneCall,
  Pill,
  Plus,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Siren,
  Sparkles,
  Stethoscope,
  Trash2,
  UserPlus,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import './App.css'

const CameraFallDetection = lazy(() => import('./CameraFallDetection'))

type View = 'dashboard' | 'chat' | 'medications' | 'safety' | 'contacts'

type Contact = {
  id: number
  name: string
  phone: string
  relationship: string
}

type Medication = {
  id: number
  name: string
  dosage: string
  time: string
  taken: boolean
}

type CareEvent = {
  id: number
  event_type: string
  title: string
  detail: string
  severity: 'info' | 'warning' | 'critical'
  created_at: string
}

type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  pending?: boolean
}

const navItems: { id: View; label: string; icon: typeof Home }[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'chat', label: 'CareBot Chat', icon: MessageCircle },
  { id: 'medications', label: 'Medications', icon: Pill },
  { id: 'safety', label: 'Safety Monitor', icon: ShieldCheck },
  { id: 'contacts', label: 'Emergency Contacts', icon: Users },
]

const quickPrompts = [
  'How can I sleep better tonight?',
  'Give me a simple morning routine',
  'What are basic fall prevention tips?',
]

async function api<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.error || `Request failed (${response.status})`)
  }
  return response.json() as Promise<T>
}

function formatTime(value: string) {
  const [hours, minutes] = value.split(':').map(Number)
  const hour = hours % 12 || 12
  const suffix = hours >= 12 ? 'PM' : 'AM'
  return `${hour}:${minutes.toString().padStart(2, '0')} ${suffix}`
}

function formatEventTime(value: string, currentTime: Date) {
  const timestamp = Date.parse(value)
  const diff = currentTime.getTime() - timestamp
  if (diff < 60_000) return 'Just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`
  const dayKey = new Intl.DateTimeFormat('en-CA').format(timestamp)
  if (dayKey === new Intl.DateTimeFormat('en-CA').format(currentTime)) {
    return new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).format(timestamp)
  }
  return new Intl.DateTimeFormat([], { month: 'short', day: 'numeric' }).format(timestamp)
}

function formatEventFull(value: string) {
  return new Intl.DateTimeFormat([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(Date.parse(value))
}

function App() {
  const [activeView, setActiveView] = useState<View>('dashboard')
  const [now, setNow] = useState(() => new Date())
  const [contacts, setContacts] = useState<Contact[]>([])
  const [medications, setMedications] = useState<Medication[]>([])
  const [events, setEvents] = useState<CareEvent[]>([])
  const [backendError, setBackendError] = useState('')
  const [backendLoading, setBackendLoading] = useState(true)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [emergencyActive, setEmergencyActive] = useState(false)
  const [cameraDetectionActive, setCameraDetectionActive] = useState(false)
  const [fallAlertOpen, setFallAlertOpen] = useState(false)
  const [callConfirm, setCallConfirm] = useState<{ label: string; phone: string } | null>(null)
  const [toast, setToast] = useState('')
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: 'assistant',
      content:
        "Hello! I'm CareBot, your personal care companion. I can help with daily routines, wellness tips, medications, and friendly conversation.",
    },
  ])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const [chatError, setChatError] = useState('')
  const [medFormOpen, setMedFormOpen] = useState(false)
  const [medForm, setMedForm] = useState({ name: '', dosage: '', time: '08:00' })
  const [contactFormOpen, setContactFormOpen] = useState(false)
  const [contactForm, setContactForm] = useState({ name: '', phone: '', relationship: '' })
  const chatEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [contactData, medicationData, eventData] = await Promise.all([
          api<{ contacts: Contact[] }>('/api/contacts'),
          api<{ medications: Medication[] }>('/api/medications'),
          api<{ events: CareEvent[] }>('/api/events'),
        ])
        if (!cancelled) {
          setContacts(contactData.contacts)
          setMedications(medicationData.medications)
          setEvents(eventData.events)
          setBackendError('')
        }
      } catch (error) {
        if (!cancelled) {
          setBackendError(error instanceof Error ? error.message : 'Unable to connect to local backend')
        }
      } finally {
        if (!cancelled) setBackendLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages, chatLoading])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(timer)
  }, [toast])

  const primaryContact = contacts[0]
  const upcomingMedications = useMemo(
    () =>
      [...medications]
        .sort((a, b) => a.time.localeCompare(b.time))
        .filter((medication) => !medication.taken),
    [medications],
  )

  const currentDate = now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
  const currentTime = now.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  })

  function navigate(view: View) {
    setActiveView(view)
    setMobileMenuOpen(false)
  }

  async function recordEvent(
    eventType: string,
    title: string,
    detail: string,
    severity: CareEvent['severity'] = 'info',
  ) {
    const result = await api<{ event: CareEvent }>('/api/events', {
      method: 'POST',
      body: JSON.stringify({ event_type: eventType, title, detail, severity }),
    })
    setEvents((current) => [result.event, ...current])
  }

  async function testFallDetection() {
    setEmergencyActive(true)
    setFallAlertOpen(true)
    try {
      await recordEvent(
        'fall_simulation',
        'Simulated fall detected',
        'Demo sensor reading triggered an emergency alert. No real sensor is connected.',
        'critical',
      )
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to save alert')
    }

  }

  async function handleCameraFallDetected() {
    setEmergencyActive(true)
    try {
      await recordEvent(
        'camera_fall_candidate',
        'Possible fall detected',
        'AI pose analysis identified a rapid downward movement and a possible fallen posture.',
        'critical',
      )
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to save fall alert')
    }
  }

  async function handleCameraSafe() {
    setEmergencyActive(false)
    try {
      await recordEvent(
        'camera_fall_safe',
        'Fall alert marked safe',
        'The user responded “I’m Safe” to the webcam fall alert.',
        'info',
      )
      setToast('Alert marked safe')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to save safe response')
    }
  }

  function handleCameraCallHelp() {
    if (primaryContact) {
      setCallConfirm({ label: primaryContact.name, phone: primaryContact.phone })
    } else {
      navigate('contacts')
    }
  }

  async function cancelFalseAlarm() {
    setEmergencyActive(false)
    setFallAlertOpen(false)
    try {
      await recordEvent(
        'false_alarm',
        'False alarm cancelled',
        'The simulated fall alert was cancelled by the user.',
        'info',
      )
      setToast('False alarm cancelled')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to save alert')
    }
  }

  async function addMedication(event: FormEvent) {
    event.preventDefault()
    try {
      const result = await api<{ medication: Medication }>('/api/medications', {
        method: 'POST',
        body: JSON.stringify(medForm),
      })
      setMedications((current) => [...current, result.medication])
      setMedForm({ name: '', dosage: '', time: '08:00' })
      setMedFormOpen(false)
      setToast('Medication reminder added')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to add medication')
    }
  }

  async function markTaken(medication: Medication) {
    try {
      const result = await api<{ medication: Medication }>(`/api/medications/${medication.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ taken: !medication.taken }),
      })
      setMedications((current) =>
        current.map((item) => (item.id === medication.id ? result.medication : item)),
      )
      setToast(result.medication.taken ? 'Marked as taken' : 'Reminder reopened')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to update medication')
    }
  }

  async function deleteMedication(id: number) {
    try {
      await api<{ ok: boolean }>(`/api/medications/${id}`, { method: 'DELETE' })
      setMedications((current) => current.filter((item) => item.id !== id))
      setToast('Medication removed')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to remove medication')
    }
  }

  async function addContact(event: FormEvent) {
    event.preventDefault()
    try {
      const result = await api<{ contact: Contact }>('/api/contacts', {
        method: 'POST',
        body: JSON.stringify(contactForm),
      })
      setContacts((current) => [...current, result.contact])
      setContactForm({ name: '', phone: '', relationship: '' })
      setContactFormOpen(false)
      setToast('Emergency contact added')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to add contact')
    }
  }

  async function deleteContact(id: number) {
    try {
      await api<{ ok: boolean }>(`/api/contacts/${id}`, { method: 'DELETE' })
      setContacts((current) => current.filter((item) => item.id !== id))
      setToast('Contact removed')
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Unable to remove contact')
    }
  }

  async function sendChat(messageText = chatInput) {
    const text = messageText.trim()
    if (!text || chatLoading) return
    setChatInput('')
    setChatError('')
    setChatMessages((current) => [...current, { role: 'user', content: text }])
    setChatLoading(true)
    try {
      const result = await api<{ response: string }>('/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          history: chatMessages.slice(-8),
        }),
      })
      setChatMessages((current) => [
        ...current,
        { role: 'assistant', content: result.response },
      ])
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI service unavailable'
      setChatError(message)
      setChatMessages((current) => [
        ...current,
        {
          role: 'assistant',
          content:
            'I could not reach the local AI service. Please make sure Ollama and the CareBot AI backend are running.',
        },
      ])
    } finally {
      setChatLoading(false)
    }
  }

  function confirmCall() {
    if (!callConfirm) return
    const phone = callConfirm.phone.replace(/[^\d+]/g, '')
    setCallConfirm(null)
    window.location.href = `tel:${phone}`
  }

  function renderDashboard() {
    return (
      <div className="view-stack">
        <section className="welcome-section">
          <div>
            <p className="eyebrow">YOUR CARE SPACE</p>
            <h1>Good morning, Eleanor <span>👋</span></h1>
            <p>Here’s everything you need for a calm, healthy day.</p>
          </div>
          <div className="date-pill">
            <CalendarDays size={20} />
            <div>
              <strong>{currentDate}</strong>
              <span>{currentTime}</span>
            </div>
          </div>
        </section>

        {backendError && (
          <div className="backend-banner">
            <WifiOff size={20} />
            <div>
              <strong>Local services need attention</strong>
              <span>{backendError}</span>
            </div>
            <button onClick={() => window.location.reload()}>Retry</button>
          </div>
        )}

        <section className="hero-card">
          <div className="hero-copy">
            <span className="status-chip"><span /> CareBot is ready</span>
            <h2>How can I care for you today?</h2>
            <p>Ask about wellness, daily routines, medications, or simply have a friendly conversation.</p>
            <button className="primary-button" onClick={() => navigate('chat')}>
              <MessageCircle size={20} />
              Talk to CareBot
              <ArrowRight size={18} />
            </button>
          </div>
          <div className="bot-orb" aria-hidden="true">
            <div className="orb-ring" />
            <Bot size={54} strokeWidth={1.7} />
            <span className="orb-sparkle sparkle-one"><Sparkles size={18} /></span>
            <span className="orb-sparkle sparkle-two"><Sparkles size={14} /></span>
          </div>
        </section>

        <section className="section-heading">
          <div>
            <h2>Today at a glance</h2>
            <p>A simple overview of your care and safety.</p>
          </div>
          <button className="text-button" onClick={() => navigate('medications')}>
            View all <ChevronRight size={17} />
          </button>
        </section>

        <section className="overview-grid">
          <article className="care-card medication-card">
            <div className="card-icon blue"><Pill size={23} /></div>
            <div className="card-copy">
              <span>Next medication</span>
              {upcomingMedications[0] ? (
                <>
                  <h3>{upcomingMedications[0].name}</h3>
                  <p>{upcomingMedications[0].dosage} · {formatTime(upcomingMedications[0].time)}</p>
                </>
              ) : (
                <>
                  <h3>All caught up</h3>
                  <p>No remaining reminders today</p>
                </>
              )}
            </div>
            <button className="round-action" onClick={() => navigate('medications')} aria-label="Open medications">
              <ChevronRight size={20} />
            </button>
          </article>

          <article className="care-card safety-card">
            <div className="card-icon mint"><ShieldCheck size={23} /></div>
            <div className="card-copy">
              <span>Safety status</span>
              <h3>{emergencyActive ? 'Emergency active' : 'Everything looks good'}</h3>
              <p>{emergencyActive ? 'Review the active alert' : 'Normal activity detected'}</p>
            </div>
            <button className="round-action" onClick={() => navigate('safety')} aria-label="Open safety">
              <ChevronRight size={20} />
            </button>
          </article>

          <article className="care-card wellness-card">
            <div className="card-icon lavender"><HeartPulse size={23} /></div>
            <div className="card-copy">
              <span>Daily wellness</span>
              <h3>Ready for a check-in?</h3>
              <p>Take a moment to share how you feel</p>
            </div>
            <button className="round-action" onClick={() => navigate('chat')} aria-label="Open wellness chat">
              <ChevronRight size={20} />
            </button>
          </article>
        </section>

        <section className="dashboard-bottom-grid">
          <div className="content-card">
            <div className="content-card-header">
              <div>
                <h3>Recent activity</h3>
                <p>Your latest care and safety updates</p>
              </div>
              <button className="text-button" onClick={() => navigate('safety')}>
                View history <ChevronRight size={17} />
              </button>
            </div>
            <div className="activity-list">
              {events.slice(0, 4).map((event) => (
                <div className="activity-row" key={event.id}>
                  <span className={`activity-icon ${event.severity}`}>
                    {event.severity === 'critical' ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
                  </span>
                  <div>
                    <strong>{event.title}</strong>
                    <p>{event.detail}</p>
                  </div>
                  <time>{formatEventTime(event.created_at, now)}</time>
                </div>
              ))}
              {!events.length && (
                <div className="empty-inline">
                  <CircleDot size={20} />
                  No recent activity yet
                </div>
              )}
            </div>
          </div>

          <div className="emergency-card">
            <div className={`emergency-status ${emergencyActive ? 'active' : ''}`}>
              <span><Siren size={18} /></span>
              {emergencyActive ? 'Emergency alert active' : 'Emergency assistance ready'}
            </div>
            <h3>{emergencyActive ? 'Need help right now?' : 'You’re never alone'}</h3>
            <p>
              {emergencyActive
                ? 'The simulated alert is active. Confirm a call or cancel if this was a false alarm.'
                : 'Your emergency contact and 112 assistance are available at any time.'}
            </p>
            <div className="emergency-actions">
              <button
                className="emergency-button"
                onClick={() =>
                  primaryContact
                    ? setCallConfirm({ label: primaryContact.name, phone: primaryContact.phone })
                    : navigate('contacts')
                }
              >
                <PhoneCall size={19} /> Call emergency contact
              </button>
              <button
                className="secondary-emergency"
                onClick={() => setCallConfirm({ label: 'India Emergency 112', phone: '112' })}
              >
                <Phone size={18} /> Call 112
              </button>
            </div>
          </div>
        </section>
      </div>
    )
  }

  function renderChat() {
    return (
      <div className="chat-layout">
        <section className="chat-main">
          <div className="chat-header">
            <div className="chat-avatar"><Bot size={28} /></div>
            <div>
              <h2>CareBot</h2>
              <p><span /> Powered by local Ollama · llama3.2:1b</p>
            </div>
            <button className="icon-button" aria-label="Chat information" title="CareBot provides general wellness support, not medical diagnosis">
              <Info size={20} />
            </button>
          </div>
          <div className="chat-messages">
            <div className="chat-date">Today</div>
            {chatMessages.map((message, index) => (
              <div className={`message-row ${message.role}`} key={`${message.role}-${index}`}>
                {message.role === 'assistant' && <span className="message-avatar"><Bot size={17} /></span>}
                <div className="message-bubble">{message.content}</div>
              </div>
            ))}
            {chatLoading && (
              <div className="message-row assistant">
                <span className="message-avatar"><Bot size={17} /></span>
                <div className="message-bubble typing">
                  <span /><span /><span />
                </div>
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
          {chatError && <div className="chat-error"><WifiOff size={17} /> {chatError}</div>}
          <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); sendChat() }}>
            <button type="button" className="composer-icon" aria-label="Voice input unavailable" title="Voice input is not available in this demo">
              <Activity size={19} />
            </button>
            <input
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              placeholder="Ask CareBot anything..."
              aria-label="Chat message"
            />
            <button type="submit" className="send-button" disabled={!chatInput.trim() || chatLoading} aria-label="Send message">
              <Send size={20} />
            </button>
          </form>
          <p className="chat-disclaimer">
            CareBot offers general wellness support and cannot diagnose conditions or prescribe medicine.
          </p>
        </section>

        <aside className="chat-sidebar">
          <div className="chat-sidebar-card">
            <span className="sidebar-card-icon"><Sparkles size={20} /></span>
            <h3>Try asking about</h3>
            <div className="prompt-list">
              {quickPrompts.map((prompt) => (
                <button key={prompt} onClick={() => sendChat(prompt)}>
                  {prompt}
                  <ChevronRight size={17} />
                </button>
              ))}
            </div>
          </div>
          <div className="local-ai-card">
            <div><Wifi size={18} /><strong>Offline & private</strong></div>
            <p>Your conversation is processed locally by Ollama. No cloud AI account is required.</p>
          </div>
        </aside>
      </div>
    )
  }

  function renderMedications() {
    return (
      <div className="view-stack">
        <div className="page-title-row">
          <div>
            <p className="eyebrow">DAILY ROUTINE</p>
            <h1>Medication reminders</h1>
            <p>Keep your daily medication schedule clear and easy to manage.</p>
          </div>
          <button className="primary-button" onClick={() => setMedFormOpen(true)}>
            <Plus size={20} /> Add medication
          </button>
        </div>

        {medFormOpen && (
          <form className="form-card" onSubmit={addMedication}>
            <div className="form-card-header">
              <div>
                <h3>Add a medication reminder</h3>
                <p>Enter the medicine name, dosage and preferred time.</p>
              </div>
              <button type="button" className="icon-button" onClick={() => setMedFormOpen(false)}><X size={20} /></button>
            </div>
            <div className="form-grid">
              <label>
                Medicine name
                <input required value={medForm.name} onChange={(event) => setMedForm({ ...medForm, name: event.target.value })} placeholder="e.g. Vitamin D" />
              </label>
              <label>
                Dosage
                <input required value={medForm.dosage} onChange={(event) => setMedForm({ ...medForm, dosage: event.target.value })} placeholder="e.g. 1 tablet" />
              </label>
              <label>
                Reminder time
                <input required type="time" value={medForm.time} onChange={(event) => setMedForm({ ...medForm, time: event.target.value })} />
              </label>
            </div>
            <div className="form-actions">
              <button type="button" className="ghost-button" onClick={() => setMedFormOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button"><Plus size={18} /> Save reminder</button>
            </div>
          </form>
        )}

        <section className="med-summary-grid">
          <article>
            <span className="summary-icon blue"><Pill size={22} /></span>
            <div><strong>{medications.length}</strong><p>Total reminders</p></div>
          </article>
          <article>
            <span className="summary-icon mint"><CheckCircle2 size={22} /></span>
            <div><strong>{medications.filter((item) => item.taken).length}</strong><p>Taken today</p></div>
          </article>
          <article>
            <span className="summary-icon amber"><Clock size={22} /></span>
            <div><strong>{upcomingMedications.length}</strong><p>Still upcoming</p></div>
          </article>
        </section>

        <section className="list-card">
          <div className="list-card-header">
            <div><h3>Today’s reminders</h3><p>{currentDate}</p></div>
            <span className="muted-pill">{medications.length} items</span>
          </div>
          <div className="medication-list">
            {medications
              .slice()
              .sort((a, b) => a.time.localeCompare(b.time))
              .map((medication) => (
                <article className={`medication-row ${medication.taken ? 'completed' : ''}`} key={medication.id}>
                  <span className="time-badge"><Clock size={16} /> {formatTime(medication.time)}</span>
                  <div className="medication-detail">
                    <h4>{medication.name}</h4>
                    <p>{medication.dosage}</p>
                  </div>
                  <button
                    className={`taken-button ${medication.taken ? 'done' : ''}`}
                    onClick={() => markTaken(medication)}
                  >
                    {medication.taken ? <Check size={18} /> : <CircleDot size={18} />}
                    {medication.taken ? 'Taken' : 'Mark taken'}
                  </button>
                  <button className="delete-button" onClick={() => deleteMedication(medication.id)} aria-label={`Remove ${medication.name}`}>
                    <Trash2 size={18} />
                  </button>
                </article>
              ))}
            {!medications.length && (
              <div className="empty-state">
                <Pill size={34} />
                <h3>No medication reminders yet</h3>
                <p>Add your first reminder to start your daily schedule.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    )
  }

  function renderSafety() {
    return (
      <div className="view-stack">
        <div className="page-title-row">
          <div>
            <p className="eyebrow">SAFETY MONITOR</p>
            <h1>Fall detection & emergency</h1>
            <p>Use webcam pose analysis or test the simulated emergency workflow.</p>
          </div>
          <span className="demo-label"><Info size={16} /> Demo sensor only</span>
        </div>

        <section className="safety-hero">
          <div className="sensor-visual">
            <div className="sensor-pulse" />
            <span><Shield size={42} /></span>
          </div>
          <div className="sensor-copy">
            <span className={`status-chip ${cameraDetectionActive ? 'green' : ''}`}>
              <span /> Camera fall detection {cameraDetectionActive ? 'active' : 'inactive'}
            </span>
            <h2>{emergencyActive ? 'Emergency alert is active' : cameraDetectionActive ? 'Monitoring movement' : 'Camera monitoring is off'}</h2>
            <p>
              {emergencyActive
                ? 'A possible fall alert is active. Respond or confirm a call for help.'
                : 'Start webcam monitoring to analyze body pose. This assistive prototype is not a replacement for emergency services.'}
            </p>
            <div className="sensor-meta">
              <span><Wifi size={17} /> Browser camera</span>
              <span><Activity size={17} /> MoveNet pose model</span>
              <span><Clock size={17} /> Private local analysis</span>
            </div>
          </div>
        </section>

        <Suspense
          fallback={
            <section className="camera-loading-card">
              <LoaderCircle size={22} className="spin" />
              Loading camera fall detection...
            </section>
          }
        >
          <CameraFallDetection
            onFallDetected={handleCameraFallDetected}
            onSafe={handleCameraSafe}
            onCallHelp={handleCameraCallHelp}
            onStatusChange={setCameraDetectionActive}
          />
        </Suspense>

        <section className="safety-action-grid">
          <article className="test-fall-card">
            <span className="card-icon red"><AlertTriangle size={24} /></span>
            <h3>Test fall detection</h3>
            <p>Trigger a simulated fall event to see the emergency alert and response workflow.</p>
            <button className="danger-button" onClick={testFallDetection}>
              <Siren size={20} /> Test fall detection
            </button>
            <small><Info size={14} /> This is a demonstration only.</small>
          </article>
          <article className="emergency-ready-card">
            <span className="card-icon blue"><PhoneCall size={24} /></span>
            <h3>Emergency assistance</h3>
            <p>Registered contact and India’s emergency number are ready for confirmed calls.</p>
            <div className="quick-call-list">
              <button onClick={() => primaryContact ? setCallConfirm({ label: primaryContact.name, phone: primaryContact.phone }) : navigate('contacts')}>
                <span><Phone size={17} /></span>
                <div><strong>{primaryContact?.name || 'Add emergency contact'}</strong><small>{primaryContact?.phone || 'No contact registered'}</small></div>
                <ChevronRight size={18} />
              </button>
              <button onClick={() => setCallConfirm({ label: 'India Emergency 112', phone: '112' })}>
                <span className="red"><Phone size={17} /></span>
                <div><strong>Emergency call 112</strong><small>India emergency number</small></div>
                <ChevronRight size={18} />
              </button>
            </div>
          </article>
        </section>

        <section className="list-card">
          <div className="list-card-header">
            <div><h3>Alert history</h3><p>Recent demo and safety events</p></div>
          </div>
          <div className="history-list">
            {events.map((event) => (
              <article key={event.id}>
                <span className={`history-icon ${event.severity}`}>
                  {event.severity === 'critical' ? <AlertTriangle size={19} /> : <CheckCircle2 size={19} />}
                </span>
                <div>
                  <h4>{event.title}</h4>
                  <p>{event.detail}</p>
                </div>
                <time>{formatEventFull(event.created_at)}</time>
              </article>
            ))}
            {!events.length && (
              <div className="empty-state">
                <ShieldCheck size={34} />
                <h3>No safety events yet</h3>
                <p>Test the demo to create your first alert history item.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    )
  }

  function renderContacts() {
    return (
      <div className="view-stack">
        <div className="page-title-row">
          <div>
            <p className="eyebrow">YOUR SUPPORT NETWORK</p>
            <h1>Emergency contacts</h1>
            <p>Add trusted family or caregivers who can help when needed.</p>
          </div>
          <button className="primary-button" onClick={() => setContactFormOpen(true)}>
            <UserPlus size={20} /> Add contact
          </button>
        </div>

        {contactFormOpen && (
          <form className="form-card" onSubmit={addContact}>
            <div className="form-card-header">
              <div>
                <h3>Add an emergency contact</h3>
                <p>Use a phone number that can receive calls from this device.</p>
              </div>
              <button type="button" className="icon-button" onClick={() => setContactFormOpen(false)}><X size={20} /></button>
            </div>
            <div className="form-grid">
              <label>
                Family member name
                <input required value={contactForm.name} onChange={(event) => setContactForm({ ...contactForm, name: event.target.value })} placeholder="e.g. Sarah" />
              </label>
              <label>
                Phone number
                <input required value={contactForm.phone} onChange={(event) => setContactForm({ ...contactForm, phone: event.target.value })} placeholder="+91 98765 43210" />
              </label>
              <label>
                Relationship
                <input required value={contactForm.relationship} onChange={(event) => setContactForm({ ...contactForm, relationship: event.target.value })} placeholder="e.g. Daughter" />
              </label>
            </div>
            <div className="form-actions">
              <button type="button" className="ghost-button" onClick={() => setContactFormOpen(false)}>Cancel</button>
              <button type="submit" className="primary-button"><Plus size={18} /> Save contact</button>
            </div>
          </form>
        )}

        <section className="contact-grid">
          {contacts.map((contact, index) => (
            <article className="contact-card" key={contact.id}>
              <div className={`contact-avatar avatar-${index % 4}`}>
                {contact.name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
              </div>
              <div className="contact-card-copy">
                <span>{contact.relationship}</span>
                <h3>{contact.name}</h3>
                <p><Phone size={16} /> {contact.phone}</p>
              </div>
              <div className="contact-card-actions">
                <button className="call-button" onClick={() => setCallConfirm({ label: contact.name, phone: contact.phone })}>
                  <PhoneCall size={18} /> Call
                </button>
                <button className="delete-button" onClick={() => deleteContact(contact.id)} aria-label={`Remove ${contact.name}`}>
                  <Trash2 size={18} />
                </button>
              </div>
            </article>
          ))}
          {!contacts.length && (
            <div className="empty-state wide">
              <Users size={34} />
              <h3>No emergency contacts yet</h3>
              <p>Add a trusted family member or caregiver to make assistance easier.</p>
            </div>
          )}
        </section>

        <section className="emergency-number-card">
          <span className="card-icon red"><Siren size={24} /></span>
          <div>
            <h3>India emergency number</h3>
            <p>Call 112 for police, ambulance or fire assistance. Confirmation is always required.</p>
          </div>
          <button className="danger-button" onClick={() => setCallConfirm({ label: 'India Emergency 112', phone: '112' })}>
            <Phone size={18} /> Call 112
          </button>
        </section>
      </div>
    )
  }

  function renderActiveView() {
    if (activeView === 'chat') return renderChat()
    if (activeView === 'medications') return renderMedications()
    if (activeView === 'safety') return renderSafety()
    if (activeView === 'contacts') return renderContacts()
    return renderDashboard()
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileMenuOpen ? 'open' : ''}`}>
        <div className="brand">
          <span className="brand-mark"><HeartPulse size={27} /></span>
          <div><strong>CareBot</strong><small>Your care companion</small></div>
        </div>
        <nav>
          <p>CARE MENU</p>
          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <button
                className={activeView === item.id ? 'active' : ''}
                onClick={() => navigate(item.id)}
                key={item.id}
              >
                <Icon size={20} />
                <span>{item.label}</span>
                {activeView === item.id && <ChevronRight size={17} />}
              </button>
            )
          })}
        </nav>
        <div className="sidebar-help">
          <span><Stethoscope size={20} /></span>
          <div><strong>Need assistance?</strong><p>CareBot is here for friendly guidance.</p></div>
          <button onClick={() => navigate('chat')}>Start a conversation</button>
        </div>
        <div className="sidebar-profile">
          <span className="profile-avatar">E</span>
          <div><strong>Eleanor</strong><small>Personal care profile</small></div>
          <ChevronDown size={17} />
        </div>
      </aside>

      {mobileMenuOpen && <button className="mobile-backdrop" onClick={() => setMobileMenuOpen(false)} aria-label="Close menu" />}

      <main>
        <header className="topbar">
          <button className="mobile-menu" onClick={() => setMobileMenuOpen(true)} aria-label="Open menu"><Menu size={23} /></button>
          <div className="topbar-search">
            <Search size={18} />
            <span>Search CareBot</span>
          </div>
          <div className="topbar-actions">
            <span className="backend-status">
              {backendLoading ? <LoaderCircle size={16} className="spin" /> : backendError ? <WifiOff size={16} /> : <Wifi size={16} />}
              {backendLoading ? 'Connecting' : backendError ? 'Backend offline' : 'Local backend'}
            </span>
            <button className="notification-button" aria-label="Notifications">
              <Bell size={20} />
              {events.length > 0 && <span />}
            </button>
            <div className="topbar-profile">
              <span>E</span>
              <div><strong>Eleanor</strong><small>Personal profile</small></div>
            </div>
          </div>
        </header>
        <div className="page-content">{renderActiveView()}</div>
      </main>

      {fallAlertOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="fall-alert-title">
          <div className="alert-modal">
            <span className="alert-modal-icon"><Siren size={34} /></span>
            <span className="demo-pill">SIMULATED FALL EVENT</span>
            <h2 id="fall-alert-title">Emergency alert detected</h2>
            <p>
              A demo fall reading was detected. This is a simulation—no real sensor is connected.
            </p>
            <div className="alert-contact">
              <span className="contact-mini-avatar">{primaryContact?.name?.[0] || '?'}</span>
              <div>
                <small>Registered emergency contact</small>
                <strong>{primaryContact?.name || 'No contact registered'}</strong>
                <span>{primaryContact?.phone || 'Add a contact in the Contacts section'}</span>
              </div>
            </div>
            <div className="alert-actions">
              <button
                className="danger-button"
                onClick={() =>
                  primaryContact
                    ? setCallConfirm({ label: primaryContact.name, phone: primaryContact.phone })
                    : navigate('contacts')
                }
              >
                <PhoneCall size={20} /> Call emergency contact
              </button>
              <button
                className="secondary-danger"
                onClick={() => setCallConfirm({ label: 'India Emergency 112', phone: '112' })}
              >
                <Phone size={19} /> Emergency call 112
              </button>
              <button className="cancel-false" onClick={cancelFalseAlarm}>
                Cancel — this was a false alarm
              </button>
            </div>
            <small className="alert-disclaimer">
              CareBot does not dispatch an ambulance unless a real emergency service integration confirms it.
            </small>
          </div>
        </div>
      )}

      {callConfirm && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="call-confirm-title">
          <div className="confirm-modal">
            <span className="confirm-icon"><PhoneCall size={28} /></span>
            <h2 id="call-confirm-title">Confirm call</h2>
            <p>Open your device dialer to call <strong>{callConfirm.label}</strong> at <strong>{callConfirm.phone}</strong>?</p>
            <div className="confirm-actions">
              <button className="ghost-button" onClick={() => setCallConfirm(null)}>Cancel</button>
              <button className="primary-button" onClick={confirmCall}><Phone size={18} /> Confirm call</button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast">
          <CheckCircle2 size={19} /> {toast}
        </div>
      )}
    </div>
  )
}

export default App
