'use client';

import { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  FileText,
  Plus,
  Search,
  CheckCircle,
  AlertCircle,
  Mail,
  Copy,
  Trash2,
  Edit,
  Building,
  X,
  DollarSign,
  CreditCard,
  Bell,
  BellOff,
  Send,
  RotateCcw,
} from 'lucide-react';
import {
  updateInvoice,
  createStandaloneInvoice,
  sendInvoiceEmail,
  duplicateInvoice,
  deleteInvoice,
  markInvoicePaid,
  recordInvoicePayment,
  toggleInvoiceAutoRemind,
  updateInvoiceReminderRecipients,
  sendInvoiceReminder,
  runAutomatedInvoiceReminders,
} from '../app/actions';
import { ClientRecord } from './ClientManagement';
import SendEmailModal from './SendEmailModal';
import {
  MAX_REMINDER_RECIPIENTS,
  isValidStrictEmail,
  parseReminderEmailList,
} from '../lib/emailValidation';

export interface InvoiceItem {
  id?: string;
  description: string;
  quantity: number;
  unitPriceZar: number;
  totalZar: number;
}

export interface InvoiceRecord {
  id: string;
  leadId?: string;
  clientName: string;
  contactName?: string;
  clientCompany?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientAddress?: string;
  clientVat?: string;
  clientReg?: string;
  paymentTerms?: string;
  project: string;
  amount: number;
  amountPaid?: number;
  status: string;
  createdAt: string;
  dueDate?: string;
  daysOverdue?: number;
  autoRemind?: boolean;
  reminderEmails?: string[];
  reminderCount?: number;
  lastReminderAt?: string;
  lastReminderStage?: string;
  nextDueStage?: string | null;
  items?: InvoiceItem[];
}

function getEffectiveReminderEmails(inv: InvoiceRecord): string[] {
  if (Array.isArray(inv.reminderEmails) && inv.reminderEmails.length > 0) {
    return parseReminderEmailList(inv.reminderEmails).valid;
  }
  if (inv.clientEmail && inv.clientEmail.trim()) {
    return parseReminderEmailList(inv.clientEmail).valid;
  }
  return [];
}

const formatZAR = (val: number) =>
  new Intl.NumberFormat('en-ZA', { style: 'currency', currency: 'ZAR' }).format(val || 0);

export default function InvoiceManagement({
  initialInvoices,
  initialClients,
}: {
  initialInvoices: InvoiceRecord[];
  initialClients: ClientRecord[];
}) {
  const router = useRouter();
  const [invoices, setInvoices] = useState<InvoiceRecord[]>(initialInvoices);

  useEffect(() => {
    setInvoices(initialInvoices);
  }, [initialInvoices]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modals state
  const [editingInvoice, setEditingInvoice] = useState<InvoiceRecord | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [emailModalInvoice, setEmailModalInvoice] = useState<InvoiceRecord | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  // Record Payment Modal state
  const [recordPaymentInvoice, setRecordPaymentInvoice] = useState<InvoiceRecord | null>(null);
  const [paymentAmountInput, setPaymentAmountInput] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<'set' | 'add'>('set');

  // Payment Reminder & Recipients Modal state
  const [reminderModalInvoice, setReminderModalInvoice] = useState<InvoiceRecord | null>(null);
  const [reminderRecipients, setReminderRecipients] = useState<string[]>([]);
  const [reminderEmailInput, setReminderEmailInput] = useState('');
  const [reminderModalError, setReminderModalError] = useState<string | null>(null);
  const [reminderActionLoading, setReminderActionLoading] = useState<'save' | 'send' | null>(null);

  // New Invoice Form State
  const [newClientName, setNewClientName] = useState('');
  const [newClientEmail, setNewClientEmail] = useState('');
  const [newClientPhone, setNewClientPhone] = useState('');
  const [newClientAddress, setNewClientAddress] = useState('');
  const [newClientVat, setNewClientVat] = useState('');
  const [newPaymentTerms, setNewPaymentTerms] = useState('30 Days');
  const [newProject, setNewProject] = useState('');
  const [newStatus, setNewStatus] = useState('UNPAID');
  const [newAmountPaid, setNewAmountPaid] = useState<number>(0);
  const [newItems, setNewItems] = useState<InvoiceItem[]>([
    { description: '3D Laser Scanning Site Fieldwork', quantity: 1, unitPriceZar: 12500, totalZar: 12500 },
  ]);

  // Edit Invoice Form State
  const [editClientName, setEditClientName] = useState('');
  const [editClientEmail, setEditClientEmail] = useState('');
  const [editClientPhone, setEditClientPhone] = useState('');
  const [editClientAddress, setEditClientAddress] = useState('');
  const [editClientVat, setEditClientVat] = useState('');
  const [editPaymentTerms, setEditPaymentTerms] = useState('30 Days');
  const [editProject, setEditProject] = useState('');
  const [editStatus, setEditStatus] = useState('UNPAID');
  const [editAmountPaid, setEditAmountPaid] = useState<number>(0);
  const [editItems, setEditItems] = useState<InvoiceItem[]>([]);

  // Filter Invoices
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      const matchSearch =
        (inv.clientName || '').toLowerCase().includes(search.toLowerCase()) ||
        (inv.project || '').toLowerCase().includes(search.toLowerCase()) ||
        (inv.id || '').toLowerCase().includes(search.toLowerCase());

      const isPaidStatus = (inv.status || '').toUpperCase() === 'PAID';
      const isOverdueInv = !isPaidStatus && Number(inv.daysOverdue || 0) > 0;

      const matchStatus =
        statusFilter === 'ALL'
          ? true
          : statusFilter === 'OVERDUE'
            ? isOverdueInv || (inv.status || '').toUpperCase() === 'OVERDUE'
            : (inv.status || '').toUpperCase() === statusFilter.toUpperCase();

      return matchSearch && matchStatus;
    });
  }, [invoices, search, statusFilter]);

  const dueRemindersCount = useMemo(
    () => invoices.filter((i) => Boolean(i.nextDueStage)).length,
    [invoices]
  );

  // Automatically trigger scheduled overdue reminders once per session when due
  useEffect(() => {
    if (dueRemindersCount <= 0) return;
    const sessionKey = `auto_remind_checked_${new Date().toISOString().slice(0, 10)}`;
    if (typeof window !== 'undefined' && sessionStorage.getItem(sessionKey)) return;
    if (typeof window !== 'undefined') sessionStorage.setItem(sessionKey, '1');

    runAutomatedInvoiceReminders()
      .then((res) => {
        if (res.sentCount > 0) {
          setMessage(
            `Automated Reminder Engine: Dispatched ${res.sentCount} scheduled overdue invoice reminder(s) with Invoice & Project Statement PDFs.`
          );
          router.refresh();
        }
      })
      .catch((err) => console.error('[AutoReminder Check]', err));
  }, [dueRemindersCount, router]);

  // Financial Metrics
  const metrics = useMemo(() => {
    const totalInvoiced = invoices.reduce((sum, i) => sum + (i.amount || 0), 0);
    const paidRevenue = invoices.reduce((sum, i) => {
      const isPaid = (i.status || '').toUpperCase() === 'PAID';
      const paidAmt = isPaid ? (i.amount || 0) : Number(i.amountPaid || 0);
      return sum + paidAmt;
    }, 0);
    const unpaidAR = Math.max(0, totalInvoiced - paidRevenue);
    return { totalInvoiced, paidRevenue, unpaidAR, count: invoices.length };
  }, [invoices]);

  // Open Edit Modal
  function handleOpenEdit(inv: InvoiceRecord) {
    setEditingInvoice(inv);
    setEditClientName(inv.clientName || '');
    setEditClientEmail(inv.clientEmail || '');
    setEditClientPhone(inv.clientPhone || '');
    setEditClientAddress(inv.clientAddress || '');
    setEditClientVat(inv.clientVat || '');
    setEditPaymentTerms(inv.paymentTerms || '30 Days');
    setEditProject(inv.project || '');
    setEditStatus(inv.status || 'UNPAID');
    setEditAmountPaid(inv.amountPaid || 0);
    const existingItems =
      Array.isArray(inv.items) && inv.items.length > 0
        ? inv.items.map((i) => ({ ...i }))
        : [
            {
              description: `3D Laser Scanning Services: ${inv.project || 'Project'}`,
              quantity: 1,
              unitPriceZar: inv.amount || 0,
              totalZar: inv.amount || 0,
            },
          ];
    setEditItems(existingItems);
  }

  // Handle Save Edit
  async function handleSaveEdit() {
    if (!editingInvoice) return;
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const calcTotal = editItems.reduce(
        (sum, i) => sum + (Number(i.totalZar) || Number(i.quantity || 1) * Number(i.unitPriceZar || 0)),
        0
      );

      const fd = new FormData();
      fd.set('id', editingInvoice.id);
      fd.set('clientName', editClientName);
      fd.set('clientEmail', editClientEmail);
      fd.set('clientPhone', editClientPhone);
      fd.set('clientAddress', editClientAddress);
      fd.set('clientVat', editClientVat);
      fd.set('paymentTerms', editPaymentTerms);
      fd.set('project', editProject);
      fd.set('status', editStatus);
      fd.set('amountPaid', String(editAmountPaid));
      fd.set('amount', String(calcTotal));
      fd.set('items', JSON.stringify(editItems));

      const res = await updateInvoice(fd);
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === editingInvoice.id
            ? {
                ...inv,
                clientName: editClientName,
                clientEmail: editClientEmail,
                clientPhone: editClientPhone,
                clientAddress: editClientAddress,
                clientVat: editClientVat,
                paymentTerms: editPaymentTerms,
                project: editProject,
                amount: res.amount ?? calcTotal,
                amountPaid: res.amountPaid ?? editAmountPaid,
                status: res.status ?? editStatus,
                items: editItems,
              }
            : inv
        )
      );
      setMessage(`Invoice INV-${editingInvoice.id.slice(0, 8).toUpperCase()} updated successfully!`);
      setEditingInvoice(null);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to update invoice');
    } finally {
      setLoading(false);
    }
  }

  // Handle Create New Invoice
  async function handleCreateInvoice() {
    if (!newClientName) {
      setError('Please provide a Client Name.');
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const fd = new FormData();
      fd.set('clientName', newClientName);
      fd.set('clientEmail', newClientEmail);
      fd.set('clientPhone', newClientPhone);
      fd.set('clientAddress', newClientAddress);
      fd.set('clientVat', newClientVat);
      fd.set('paymentTerms', newPaymentTerms);
      fd.set('project', newProject || '3D Laser Scanning Services');
      fd.set('status', newStatus);
      fd.set('amountPaid', String(newAmountPaid));
      fd.set('items', JSON.stringify(newItems));

      await createStandaloneInvoice(fd);
      setMessage('New Standalone Invoice created successfully!');
      setIsCreatingNew(false);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to create invoice');
    } finally {
      setLoading(false);
    }
  }

  // Handle Quick Record Payment
  async function handleRecordPaymentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!recordPaymentInvoice) return;
    setLoading(true);
    setError(null);
    setMessage(null);

    try {
      const res = await recordInvoicePayment(recordPaymentInvoice.id, Number(paymentAmountInput) || 0, paymentMode);
      setInvoices((prev) =>
        prev.map((inv) =>
          inv.id === recordPaymentInvoice.id
            ? { ...inv, amountPaid: res.amountPaid, status: res.status }
            : inv
        )
      );
      setMessage(
        `Updated payment for INV-${recordPaymentInvoice.id.slice(0, 8).toUpperCase()} — Total Paid: ${formatZAR(res.amountPaid)} (${res.status === 'PARTIAL' ? 'PARTIALLY PAID' : res.status})`
      );
      setRecordPaymentInvoice(null);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setLoading(false);
    }
  }

  // Handle Send Email
  async function handleSendEmail(invId: string) {
    setSendingId(invId);
    setError(null);
    setMessage(null);
    try {
      await sendInvoiceEmail(invId);
      setMessage('Invoice email with attached PDF sent to client!');
    } catch (err: any) {
      setError(err.message || 'Failed to send invoice email');
    } finally {
      setSendingId(null);
    }
  }

  // Close Payment Reminder Modal on Escape key (when not submitting)
  useEffect(() => {
    if (!reminderModalInvoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && reminderActionLoading === null) {
        setReminderModalInvoice(null);
        setReminderEmailInput('');
        setReminderModalError(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reminderModalInvoice, reminderActionLoading]);

  // Open Payment Reminder & Recipients Modal
  function handleOpenReminderModal(inv: InvoiceRecord) {
    setReminderModalInvoice(inv);
    setReminderRecipients(getEffectiveReminderEmails(inv));
    setReminderEmailInput('');
    setReminderModalError(null);
    setReminderActionLoading(null);
  }

  function handleCloseReminderModal() {
    if (reminderActionLoading !== null) return;
    setReminderModalInvoice(null);
    setReminderEmailInput('');
    setReminderModalError(null);
  }

  function handleAddReminderEmails() {
    if (!reminderEmailInput.trim()) return;
    const parsed = parseReminderEmailList(reminderEmailInput, reminderRecipients);
    if (parsed.invalid.length > 0) {
      setReminderModalError(
        parsed.invalid.length === 1
          ? `Invalid email address: "${parsed.invalid[0]}"`
          : `Invalid email addresses: ${parsed.invalid.map((t) => `"${t}"`).join(', ')}`
      );
      return;
    }
    if (parsed.tooMany) {
      setReminderModalError(
        `Maximum of ${MAX_REMINDER_RECIPIENTS} reminder recipients allowed per invoice.`
      );
      return;
    }
    setReminderRecipients(parsed.valid);
    setReminderEmailInput('');
    setReminderModalError(null);
  }

  function handleRemoveReminderEmail(emailToRemove: string) {
    if (reminderActionLoading !== null) return;
    setReminderRecipients((prev) =>
      prev.filter((e) => e.toLowerCase() !== emailToRemove.toLowerCase())
    );
    setReminderModalError(null);
  }

  function handleResetReminderRecipients() {
    if (!reminderModalInvoice || reminderActionLoading !== null) return;
    const primary = reminderModalInvoice.clientEmail?.trim();
    if (!primary) return;
    setReminderRecipients(parseReminderEmailList(primary).valid);
    setReminderEmailInput('');
    setReminderModalError(null);
  }

  function resolveFinalReminderRecipients(): string[] | null {
    let finalEmails = [...reminderRecipients];
    if (reminderEmailInput.trim().length > 0) {
      const parsed = parseReminderEmailList(reminderEmailInput, finalEmails);
      if (parsed.invalid.length > 0) {
        setReminderModalError(
          parsed.invalid.length === 1
            ? `Invalid email address: "${parsed.invalid[0]}"`
            : `Invalid email addresses: ${parsed.invalid.map((t) => `"${t}"`).join(', ')}`
        );
        return null;
      }
      if (parsed.tooMany) {
        setReminderModalError(
          `Maximum of ${MAX_REMINDER_RECIPIENTS} reminder recipients allowed per invoice.`
        );
        return null;
      }
      finalEmails = parsed.valid;
      setReminderRecipients(finalEmails);
      setReminderEmailInput('');
    }
    if (finalEmails.length === 0) {
      setReminderModalError('Please add at least one valid recipient email address.');
      return null;
    }
    const invalidExisting = finalEmails.find((e) => !isValidStrictEmail(e));
    if (invalidExisting) {
      setReminderModalError(`Invalid email address: "${invalidExisting}"`);
      return null;
    }
    return finalEmails;
  }

  // Save Reminder Recipients without sending immediately
  async function handleSaveReminderRecipients() {
    if (!reminderModalInvoice || reminderActionLoading !== null) return;
    const finalEmails = resolveFinalReminderRecipients();
    if (!finalEmails) return;

    const inv = reminderModalInvoice;
    const invNo = `INV-${inv.id.slice(0, 8).toUpperCase()}`;

    setReminderActionLoading('save');
    setReminderModalError(null);
    setError(null);
    setMessage(null);

    try {
      const res = await updateInvoiceReminderRecipients(inv.id, finalEmails);
      const savedEmails = Array.isArray(res.reminderEmails) ? res.reminderEmails : finalEmails;
      setInvoices((prev) =>
        prev.map((row) =>
          row.id === inv.id ? { ...row, reminderEmails: savedEmails } : row
        )
      );
      setMessage(
        `Saved ${savedEmails.length} reminder ${savedEmails.length === 1 ? 'recipient' : 'recipients'} for ${invNo} — automated & manual reminders will now go to all listed emails.`
      );
      setReminderModalInvoice(null);
      setReminderEmailInput('');
      setReminderModalError(null);
      router.refresh();
    } catch (err: unknown) {
      setReminderModalError(
        err instanceof Error ? err.message : 'Failed to save reminder recipients'
      );
    } finally {
      setReminderActionLoading(null);
    }
  }

  // Save Reminder Recipients & Send Payment Reminder Now (attaches Invoice PDF + Project Statement PDF)
  async function handleSaveAndSendReminder() {
    if (!reminderModalInvoice || reminderActionLoading !== null) return;
    const finalEmails = resolveFinalReminderRecipients();
    if (!finalEmails) return;

    const inv = reminderModalInvoice;
    const invNo = `INV-${inv.id.slice(0, 8).toUpperCase()}`;

    setReminderActionLoading('send');
    setSendingId(inv.id);
    setReminderModalError(null);
    setError(null);
    setMessage(null);

    try {
      const res = await sendInvoiceReminder(inv.id, undefined, finalEmails);
      const updatedRecipients = Array.isArray(res.recipients) ? res.recipients : finalEmails;
      setInvoices((prev) =>
        prev.map((row) =>
          row.id === inv.id
            ? {
                ...row,
                reminderEmails: updatedRecipients,
                reminderCount: Number(row.reminderCount || 0) + 1,
                lastReminderAt: res.sentAt,
                lastReminderStage: res.stage,
                nextDueStage: null,
              }
            : row
        )
      );
      setMessage(
        `Payment reminder sent to ${res.to} for ${invNo} (attached Tax Invoice PDF + Project Statement PDF).`
      );
      setReminderModalInvoice(null);
      setReminderEmailInput('');
      setReminderModalError(null);
      router.refresh();
    } catch (err: unknown) {
      setReminderModalError(
        err instanceof Error ? err.message : 'Failed to send payment reminder'
      );
    } finally {
      setReminderActionLoading(null);
      setSendingId(null);
    }
  }

  // Handle Toggle Auto-Remind per invoice
  async function handleToggleAutoRemind(inv: InvoiceRecord) {
    const nextVal = !(inv.autoRemind !== false);
    setInvoices((prev) =>
      prev.map((row) => (row.id === inv.id ? { ...row, autoRemind: nextVal } : row))
    );
    try {
      await toggleInvoiceAutoRemind(inv.id, nextVal);
      setMessage(
        `Automated reminders ${nextVal ? 'ENABLED' : 'PAUSED'} for INV-${inv.id.slice(0, 8).toUpperCase()} (${inv.project}).`
      );
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to update auto-remind setting');
    }
  }

  // Handle Run All Due Reminders
  async function handleRunDueReminders() {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await runAutomatedInvoiceReminders();
      if (res.sentCount > 0) {
        setMessage(
          `Dispatched ${res.sentCount} due invoice reminder(s) with Invoice & Project Statement PDFs attached!`
        );
      } else {
        setMessage('All unpaid/partially paid invoices are up to date on their reminder schedule.');
      }
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to run automated reminders');
    } finally {
      setLoading(false);
    }
  }

  // Handle Duplicate
  async function handleDuplicate(invId: string) {
    setLoading(true);
    try {
      await duplicateInvoice(invId);
      setMessage('Invoice duplicated successfully!');
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to duplicate invoice');
    } finally {
      setLoading(false);
    }
  }

  // Handle Delete
  async function handleDelete(invId: string) {
    if (!confirm('Are you sure you want to delete this invoice record? This action cannot be undone.')) return;
    setLoading(true);
    try {
      await deleteInvoice(invId);
      setMessage('Invoice deleted.');
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'Failed to delete invoice');
    } finally {
      setLoading(false);
    }
  }

  // Select Client in Create Form
  function handleSelectClientInCreate(clientId: string) {
    const found = initialClients.find((c) => c.id === clientId);
    if (found) {
      setNewClientName(found.company || found.name);
      setNewClientEmail(found.email || '');
      setNewClientPhone(found.phone || found.mobile || '');
      setNewClientAddress([found.billingStreet, found.billingCity, found.billingPostalCode].filter(Boolean).join(', ') || '');
      setNewClientVat(found.vatNumber || found.taxNumber || '');
      setNewPaymentTerms(found.paymentTerms || '30 Days');
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Quick Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Total Invoiced (AR)</div>
          <div className="text-xl font-black text-gray-900 mt-1">{formatZAR(metrics.totalInvoiced)}</div>
          <div className="text-[10px] text-gray-400 mt-0.5">{metrics.count} total billing documents</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs">
          <div className="text-xs font-semibold text-emerald-600 uppercase tracking-wider">Collected Revenue</div>
          <div className="text-xl font-black text-emerald-700 mt-1">{formatZAR(metrics.paidRevenue)}</div>
          <div className="text-[10px] text-emerald-600 font-medium mt-0.5">Paid & Cleared Funds</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs">
          <div className="text-xs font-semibold text-amber-600 uppercase tracking-wider">Pending Accounts Receivable</div>
          <div className="text-xl font-black text-amber-700 mt-1">{formatZAR(metrics.unpaidAR)}</div>
          <div className="text-[10px] text-amber-600 font-medium mt-0.5">Outstanding Invoices</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col justify-between gap-2">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Quick Actions & Automation</div>
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => setIsCreatingNew(true)}
              className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold px-3 py-1.5 rounded-lg text-xs transition-colors flex items-center justify-center space-x-1.5 shadow-xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create New Invoice</span>
            </button>
            <button
              type="button"
              onClick={handleRunDueReminders}
              disabled={loading}
              className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold px-3 py-1.5 rounded-lg text-[11px] transition-colors flex items-center justify-center space-x-1.5 shadow-xs cursor-pointer disabled:opacity-50"
            >
              <Bell className="w-3.5 h-3.5 text-amber-400" />
              <span>
                {dueRemindersCount > 0
                  ? `Send Due Reminders (${dueRemindersCount})`
                  : 'Run Overdue Reminder Check'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Alert Messages */}
      {message && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <CheckCircle className="w-4 h-4 text-emerald-600" />
            <span>{message}</span>
          </div>
          <button onClick={() => setMessage(null)} className="text-emerald-700 font-bold hover:text-emerald-900 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-800 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 text-rose-600" />
            <span>{error}</span>
          </div>
          <button onClick={() => setError(null)} className="text-rose-700 font-bold hover:text-rose-900 cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-2xs flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by client name, project, or INV #..."
            className="w-full border border-gray-300 rounded-lg pl-9 pr-3 py-1.5 text-xs bg-white focus:ring-2 focus:ring-orange-500"
          />
        </div>

        <div className="flex items-center space-x-2 w-full md:w-auto overflow-x-auto">
          {['ALL', 'UNPAID', 'PARTIAL', 'PAID', 'OVERDUE', 'DRAFT'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                statusFilter === st
                  ? 'bg-gray-900 text-white'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {st === 'PARTIAL' ? 'PARTIALLY PAID' : st}
            </button>
          ))}
        </div>
      </div>

      {/* Invoices Table */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-2xs overflow-hidden">
        <table className="w-full divide-y divide-gray-200 text-xs">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-3.5 py-3 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                Invoice & Status
              </th>
              <th className="px-3.5 py-3 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                Client & Project Scope
              </th>
              <th className="px-3.5 py-3 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                Amount (ZAR)
              </th>
              <th className="px-3.5 py-3 text-left text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                Issued & Due Date
              </th>
              <th className="px-3.5 py-3 text-right text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                QuickBooks Actions
              </th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {filteredInvoices.map((inv) => {
              const invNo = `INV-${inv.id.slice(0, 8).toUpperCase()}`;
              const isPaid = (inv.status || '').toUpperCase() === 'PAID';
              const isPartial = (inv.status || '').toUpperCase() === 'PARTIAL' || (inv.status || '').toUpperCase() === 'PARTIALLY PAID';
              const amountPaid = Number(inv.amountPaid || 0);
              const daysOverdue = Number(inv.daysOverdue || 0);
              const isOverdue = !isPaid && daysOverdue > 0;
              const autoRemindEnabled = inv.autoRemind !== false;
              const reminderCount = Number(inv.reminderCount || 0);
              const effectiveReminderEmails = getEffectiveReminderEmails(inv);
              const reminderRecipientCount = effectiveReminderEmails.length;

              return (
                <tr key={inv.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-3.5 py-3 align-middle">
                    <div className="font-mono font-bold text-gray-900 text-xs">{invNo}</div>
                    <div className="flex flex-wrap items-center gap-1 mt-1">
                      <span
                        className={`inline-block px-2 py-0.5 text-[9px] font-extrabold rounded-full ${
                          isPaid
                            ? 'bg-emerald-100 text-emerald-800'
                            : isPartial || (amountPaid > 0 && !isPaid)
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : isOverdue || (inv.status || '').toUpperCase() === 'OVERDUE'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {isPartial || (amountPaid > 0 && !isPaid) ? 'PARTIALLY PAID' : (inv.status || 'UNPAID').toUpperCase()}
                      </span>
                      {!isPaid && (
                        <button
                          type="button"
                          onClick={() => handleToggleAutoRemind(inv)}
                          title={
                            autoRemindEnabled
                              ? 'Automated Overdue Reminders are ON (Click to Pause)'
                              : 'Automated Overdue Reminders are PAUSED (Click to Enable)'
                          }
                          className={`inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border transition-colors cursor-pointer ${
                            autoRemindEnabled
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
                          }`}
                        >
                          {autoRemindEnabled ? <Bell className="w-2.5 h-2.5" /> : <BellOff className="w-2.5 h-2.5" />}
                          <span>{autoRemindEnabled ? 'Auto: ON' : 'Auto: OFF'}</span>
                        </button>
                      )}
                      {!isPaid && reminderRecipientCount > 1 && (
                        <button
                          type="button"
                          onClick={() => handleOpenReminderModal(inv)}
                          title={`Reminder recipients (${reminderRecipientCount}): ${effectiveReminderEmails.join(', ')} — Click to manage`}
                          className="inline-flex items-center space-x-1 px-1.5 py-0.5 rounded-full text-[9px] font-bold border bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                        >
                          <Mail className="w-2.5 h-2.5" />
                          <span>{reminderRecipientCount} emails</span>
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-3.5 py-3 align-middle max-w-[220px]">
                    <div className="font-semibold text-gray-900 text-xs truncate" title={inv.clientName}>
                      {inv.clientName}
                    </div>
                    <div className="text-[11px] text-gray-500 truncate" title={inv.project}>
                      {inv.project}
                    </div>
                  </td>
                  <td className="px-3.5 py-3 align-middle whitespace-nowrap">
                    <div className="font-black text-gray-900 text-xs">{formatZAR(inv.amount)}</div>
                    {amountPaid > 0 && !isPaid && (
                      <div className="text-[10px] space-y-0.5 mt-0.5">
                        <div className="text-emerald-700 font-bold">Paid: {formatZAR(amountPaid)}</div>
                        <div className="text-amber-800 font-extrabold">Bal: {formatZAR(Math.max(0, inv.amount - amountPaid))}</div>
                      </div>
                    )}
                  </td>
                  <td className="px-3.5 py-3 align-middle whitespace-nowrap text-[11px] text-gray-500">
                    <div>
                      Issued: {new Date(inv.createdAt).toLocaleDateString('en-ZA', { year: 'numeric', month: 'short', day: 'numeric' })}
                    </div>
                    {inv.dueDate && !isPaid && (
                      <div className="text-[10px] mt-0.5 flex items-center space-x-1">
                        <span className={isOverdue ? 'text-rose-700 font-bold' : 'text-gray-500'}>
                          Due: {new Date(inv.dueDate).toLocaleDateString('en-ZA', { month: 'short', day: 'numeric' })}
                        </span>
                        {isOverdue && (
                          <span className="bg-rose-100 text-rose-800 px-1 py-0.2 rounded text-[9px] font-extrabold">
                            {daysOverdue}d OVERDUE
                          </span>
                        )}
                      </div>
                    )}
                    {reminderCount > 0 && (
                      <div className="text-[10px] text-blue-700 font-semibold mt-0.5">
                        {reminderCount} {reminderCount === 1 ? 'reminder' : 'reminders'} sent
                      </div>
                    )}
                  </td>
                  <td className="px-3.5 py-3 align-middle text-right text-xs font-medium">
                    <div className="flex flex-wrap items-center justify-end gap-1 max-w-[330px] ml-auto">
                      {/* PDF View */}
                      <a
                        href={`/api/invoices/${inv.id}/pdf?v=${amountPaid}_${inv.status}_${inv.amount}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="View PDF Invoice Document"
                        className="inline-flex items-center space-x-1 bg-white border border-gray-300 hover:bg-gray-100 text-gray-800 font-semibold px-2 py-1 rounded-md text-[11px] transition-colors shadow-2xs"
                      >
                        <FileText className="w-3 h-3 text-orange-600" />
                        <span>PDF</span>
                      </a>

                      {/* Project Statement PDF View */}
                      <a
                        href={`/api/invoices/${inv.id}/statement/pdf?v=${amountPaid}_${inv.status}_${inv.amount}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Generate Project Statement of Account for: ${inv.project}`}
                        className="inline-flex items-center space-x-1 bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-800 font-semibold px-2 py-1 rounded-md text-[11px] transition-colors shadow-2xs"
                      >
                        <FileText className="w-3 h-3 text-amber-600" />
                        <span>Statement</span>
                      </a>

                      {/* Payment Reminder & Recipients Modal Trigger */}
                      {!isPaid && (
                        <button
                          type="button"
                          disabled={sendingId === inv.id}
                          onClick={() => handleOpenReminderModal(inv)}
                          title={
                            reminderRecipientCount > 0
                              ? `Manage reminder recipients & send payment reminder (${effectiveReminderEmails.join(', ')})`
                              : 'Manage reminder recipients & send payment reminder (with Invoice PDF + Project Statement PDF attached)'
                          }
                          className="bg-orange-50 hover:bg-orange-100 text-orange-800 font-bold border border-orange-200 px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer inline-flex items-center space-x-1 disabled:opacity-50"
                        >
                          <Bell className="w-3 h-3 text-orange-600" />
                          <span>
                            {sendingId === inv.id
                              ? '...'
                              : reminderRecipientCount > 1
                              ? `Remind (${reminderRecipientCount})`
                              : 'Remind'}
                          </span>
                        </button>
                      )}

                      {/* Record / Update Partial Payment */}
                      <button
                        type="button"
                        onClick={() => {
                          setRecordPaymentInvoice(inv);
                          const currentPaidVal = Number(inv.amountPaid || 0);
                          setPaymentMode('set');
                          setPaymentAmountInput(currentPaidVal > 0 ? currentPaidVal : inv.amount);
                        }}
                        title="Record or Update Deposit / Partial Payment"
                        className="bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold border border-amber-200 px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer inline-flex items-center space-x-1"
                      >
                        <DollarSign className="w-3 h-3 text-amber-600" />
                        <span>Payment</span>
                      </button>

                      {/* Mark Paid */}
                      {!isPaid && (
                        <form
                          action={async () => {
                            await markInvoicePaid(inv.id);
                            setInvoices((prev) =>
                              prev.map((row) =>
                                row.id === inv.id ? { ...row, status: 'PAID', amountPaid: row.amount } : row
                              )
                            );
                            router.refresh();
                          }}
                          className="inline"
                        >
                          <button
                            type="submit"
                            title="Mark Invoice as Paid in Full"
                            className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold border border-emerald-200 px-2 py-1 rounded-md text-[11px] transition-colors cursor-pointer inline-flex items-center space-x-1"
                          >
                            <CheckCircle className="w-3 h-3 text-emerald-600" />
                            <span>Paid</span>
                          </button>
                        </form>
                      )}

                      {/* Edit Button */}
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(inv)}
                        title="Edit Invoice Details & Line Items"
                        className="p-1 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-md transition-colors cursor-pointer"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>

                      {/* Send Email */}
                      <button
                        type="button"
                        onClick={() => setEmailModalInvoice(inv)}
                        title="Send PDF Invoice via Email (with CC & Attachments)"
                        className="p-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-md border border-blue-200 transition-colors cursor-pointer"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </button>

                      {/* Duplicate */}
                      <button
                        type="button"
                        onClick={() => handleDuplicate(inv.id)}
                        title="Duplicate Invoice"
                        className="p-1 bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-md transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      {/* Delete */}
                      <button
                        type="button"
                        onClick={() => handleDelete(inv.id)}
                        title="Delete Invoice"
                        className="p-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-md transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            {filteredInvoices.length === 0 && (
              <tr>
                <td colSpan={5} className="px-6 py-12 text-center text-gray-500 text-xs">
                  No invoices match your search criteria. Click <strong>"Create New Invoice"</strong> to generate a custom document.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* EDIT INVOICE MODAL */}
      {editingInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-3xl w-full p-6 space-y-6 my-8">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">
                  Edit Invoice: <span className="font-mono text-orange-600">INV-{editingInvoice.id.slice(0, 8).toUpperCase()}</span>
                </h3>
                <p className="text-xs text-gray-500">Modify client details, scope parameters, line items, and payment status.</p>
              </div>
              <button onClick={() => setEditingInvoice(null)} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Client / Company Name</label>
                <input
                  type="text"
                  value={editClientName}
                  onChange={(e) => setEditClientName(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Client Email Address</label>
                <input
                  type="email"
                  value={editClientEmail}
                  onChange={(e) => setEditClientEmail(e.target.value)}
                  placeholder="accounts@client.co.za"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Client Contact Phone</label>
                <input
                  type="text"
                  value={editClientPhone}
                  onChange={(e) => setEditClientPhone(e.target.value)}
                  placeholder="+27 82 000 0000"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Physical / Billing Address (SA Invoice Requirement)</label>
                <input
                  type="text"
                  value={editClientAddress}
                  onChange={(e) => setEditClientAddress(e.target.value)}
                  placeholder="e.g. 12 Waterfront Way, Victoria & Alfred Waterfront, Cape Town, 8001"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Customer VAT Number</label>
                <input
                  type="text"
                  value={editClientVat}
                  onChange={(e) => setEditClientVat(e.target.value)}
                  placeholder="e.g. 4980289123 (or leave blank if non-VAT)"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500 font-mono"
                />
              </div>

              <div className="sm:col-span-1">
                <label className="block text-xs font-bold text-gray-700 mb-1">Project Name & Site</label>
                <input
                  type="text"
                  value={editProject}
                  onChange={(e) => setEditProject(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Payment Terms</label>
                <select
                  value={editPaymentTerms}
                  onChange={(e) => setEditPaymentTerms(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white font-bold focus:ring-2 focus:ring-orange-500"
                >
                  <option value="30 Days">30 Days (Net 30)</option>
                  <option value="Due on Receipt">Due on Receipt (Net 0)</option>
                  <option value="7 Days">7 Days (Net 7)</option>
                  <option value="14 Days">14 Days (Net 14)</option>
                  <option value="60 Days">60 Days (Net 60)</option>
                  <option value="50% Deposit / Balance on Delivery">50% Deposit / Balance on Delivery</option>
                  <option value="COD (Cash on Delivery)">COD (Cash on Delivery)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Invoice Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => {
                    const nextSt = e.target.value;
                    setEditStatus(nextSt);
                    const calcTot = editItems.reduce(
                      (sum, i) => sum + (Number(i.quantity || 1) * Number(i.unitPriceZar || 0)),
                      0
                    );
                    if (nextSt === 'PAID') {
                      setEditAmountPaid(calcTot);
                    } else if (nextSt === 'UNPAID') {
                      setEditAmountPaid(0);
                    }
                  }}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white font-bold focus:ring-2 focus:ring-orange-500"
                >
                  <option value="UNPAID">UNPAID</option>
                  <option value="PARTIAL">PARTIALLY PAID</option>
                  <option value="PAID">PAID</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="VOID">VOID</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Deposit / Amount Paid (ZAR)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editAmountPaid}
                  onChange={(e) => {
                    const val = Math.max(0, Number(e.target.value) || 0);
                    setEditAmountPaid(val);
                    const calcTot = editItems.reduce(
                      (sum, i) => sum + (Number(i.quantity || 1) * Number(i.unitPriceZar || 0)),
                      0
                    );
                    if (val >= calcTot && calcTot > 0) {
                      setEditStatus('PAID');
                    } else if (val > 0) {
                      setEditStatus('PARTIAL');
                    } else if (editStatus === 'PARTIAL' || editStatus === 'PAID') {
                      setEditStatus('UNPAID');
                    }
                  }}
                  placeholder="0.00"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs font-bold focus:ring-2 focus:ring-orange-500 text-emerald-700"
                />
              </div>
            </div>

            {/* Line Items Editor */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">Itemized Scope & Line Items</h4>
                <button
                  type="button"
                  onClick={() =>
                    setEditItems([...editItems, { description: 'New Service Line Item', quantity: 1, unitPriceZar: 0, totalZar: 0 }])
                  }
                  className="text-xs font-bold text-orange-600 hover:text-orange-700 inline-flex items-center space-x-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Line Item</span>
                </button>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-3 py-2 text-left font-bold text-gray-600">Item Description</th>
                      <th className="px-3 py-2 text-center font-bold text-gray-600 w-16">Qty</th>
                      <th className="px-3 py-2 text-right font-bold text-gray-600 w-32">Unit Price (ZAR)</th>
                      <th className="px-3 py-2 text-right font-bold text-gray-600 w-32">Amount (ZAR)</th>
                      <th className="px-2 py-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {editItems.map((item, idx) => {
                      const lineTot = (Number(item.quantity) || 1) * (Number(item.unitPriceZar) || 0);
                      return (
                        <tr key={idx}>
                          <td className="p-2">
                            <input
                              type="text"
                              value={item.description}
                              onChange={(e) => {
                                const copy = [...editItems];
                                copy[idx].description = e.target.value;
                                setEditItems(copy);
                              }}
                              className="w-full border border-gray-300 rounded-md px-2 py-1 text-xs focus:ring-1 focus:ring-orange-500"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              min="1"
                              value={item.quantity}
                              onChange={(e) => {
                                const copy = [...editItems];
                                copy[idx].quantity = Number(e.target.value);
                                copy[idx].totalZar = copy[idx].quantity * copy[idx].unitPriceZar;
                                setEditItems(copy);
                              }}
                              className="w-full border border-gray-300 rounded-md px-2 py-1 text-xs text-center focus:ring-1 focus:ring-orange-500"
                            />
                          </td>
                          <td className="p-2">
                            <input
                              type="number"
                              value={item.unitPriceZar}
                              onChange={(e) => {
                                const copy = [...editItems];
                                copy[idx].unitPriceZar = Number(e.target.value);
                                copy[idx].totalZar = copy[idx].quantity * copy[idx].unitPriceZar;
                                setEditItems(copy);
                              }}
                              className="w-full border border-gray-300 rounded-md px-2 py-1 text-xs text-right focus:ring-1 focus:ring-orange-500"
                            />
                          </td>
                          <td className="p-2 text-right font-bold text-gray-900">
                            {formatZAR(lineTot)}
                          </td>
                          <td className="p-2 text-center">
                            <button
                              type="button"
                              onClick={() => {
                                const copy = editItems.filter((_, i) => i !== idx);
                                setEditItems(copy);
                              }}
                              className="text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Real-time Subtotal */}
              <div className="flex justify-end pt-2">
                <div className="text-right">
                  <span className="text-xs text-gray-500 font-semibold">Updated Total Amount Due: </span>
                  <span className="text-base font-black text-gray-900 ml-2">
                    {formatZAR(
                      editItems.reduce(
                        (sum, i) => sum + (Number(i.quantity || 1) * Number(i.unitPriceZar || 0)),
                        0
                      )
                    )}
                  </span>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end space-x-3 border-t border-gray-100 pt-4">
              <button
                type="button"
                onClick={() => setEditingInvoice(null)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={loading}
                className="px-5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-lg text-xs shadow-xs cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Saving Changes...' : 'Save Invoice Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE NEW STANDALONE INVOICE MODAL */}
      {isCreatingNew && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-3xl w-full p-6 space-y-6 my-8">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-black text-gray-900">Create New Billing Invoice</h3>
                <p className="text-xs text-gray-500">Generate a custom invoice from scratch or select an existing client profile.</p>
              </div>
              <button onClick={() => setIsCreatingNew(false)} className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            {initialClients.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Select Client Profile (Optional)</label>
                <select
                  onChange={(e) => handleSelectClientInCreate(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white focus:ring-2 focus:ring-orange-500"
                >
                  <option value="">-- Choose Existing Client Profile --</option>
                  {initialClients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.company ? `(${c.company})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Client / Company Name *</label>
                <input
                  type="text"
                  required
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder="e.g. Apex Logistics (Pty) Ltd"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Client Email Address</label>
                <input
                  type="email"
                  value={newClientEmail}
                  onChange={(e) => setNewClientEmail(e.target.value)}
                  placeholder="billing@client.co.za"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Client Contact Phone</label>
                <input
                  type="text"
                  value={newClientPhone}
                  onChange={(e) => setNewClientPhone(e.target.value)}
                  placeholder="+27 82 000 0000"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Physical / Billing Address (SA Invoice Requirement)</label>
                <input
                  type="text"
                  value={newClientAddress}
                  onChange={(e) => setNewClientAddress(e.target.value)}
                  placeholder="e.g. 12 Waterfront Way, Victoria & Alfred Waterfront, Cape Town, 8001"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Customer VAT Number</label>
                <input
                  type="text"
                  value={newClientVat}
                  onChange={(e) => setNewClientVat(e.target.value)}
                  placeholder="e.g. 4980289123 (or leave blank if non-VAT)"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500 font-mono"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-gray-700 mb-1">Project Description & Site</label>
                <input
                  type="text"
                  value={newProject}
                  onChange={(e) => setNewProject(e.target.value)}
                  placeholder="e.g. Paarden Eiland Industrial Scan"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs focus:ring-2 focus:ring-orange-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Payment Terms</label>
                <select
                  value={newPaymentTerms}
                  onChange={(e) => setNewPaymentTerms(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white font-bold focus:ring-2 focus:ring-orange-500"
                >
                  <option value="30 Days">30 Days (Net 30)</option>
                  <option value="Due on Receipt">Due on Receipt (Net 0)</option>
                  <option value="7 Days">7 Days (Net 7)</option>
                  <option value="14 Days">14 Days (Net 14)</option>
                  <option value="60 Days">60 Days (Net 60)</option>
                  <option value="50% Deposit / Balance on Delivery">50% Deposit / Balance on Delivery</option>
                  <option value="COD (Cash on Delivery)">COD (Cash on Delivery)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Initial Status</label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white font-bold focus:ring-2 focus:ring-orange-500"
                >
                  <option value="UNPAID">UNPAID</option>
                  <option value="PARTIAL">PARTIALLY PAID</option>
                  <option value="PAID">PAID</option>
                  <option value="DRAFT">DRAFT</option>
                </select>
              </div>

              {(newStatus === 'PARTIAL' || newAmountPaid > 0) && (
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Deposit Received (ZAR)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newAmountPaid}
                    onChange={(e) => setNewAmountPaid(Number(e.target.value))}
                    placeholder="0.00"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-xs font-bold focus:ring-2 focus:ring-orange-500 text-emerald-700"
                  />
                </div>
              )}
            </div>

            {/* Line Items */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-extrabold text-gray-900 uppercase tracking-wider">Invoice Scope Items</h4>
                <button
                  type="button"
                  onClick={() =>
                    setNewItems([...newItems, { description: 'Custom Service Scope Item', quantity: 1, unitPriceZar: 0, totalZar: 0 }])
                  }
                  className="text-xs font-bold text-orange-600 hover:text-orange-700 inline-flex items-center space-x-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Line Item</span>
                </button>
              </div>

              <div className="border border-gray-200 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-3 py-2 text-left font-bold text-gray-600">Item Description</th>
                      <th className="px-3 py-2 text-center font-bold text-gray-600 w-16">Qty</th>
                      <th className="px-3 py-2 text-right font-bold text-gray-600 w-32">Unit Price (ZAR)</th>
                      <th className="px-3 py-2 text-right font-bold text-gray-600 w-32">Amount (ZAR)</th>
                      <th className="px-2 py-2 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {newItems.map((item, idx) => (
                      <tr key={idx}>
                        <td className="p-2">
                          <input
                            type="text"
                            value={item.description}
                            onChange={(e) => {
                              const copy = [...newItems];
                              copy[idx].description = e.target.value;
                              setNewItems(copy);
                            }}
                            className="w-full border border-gray-300 rounded-md px-2 py-1 text-xs focus:ring-1 focus:ring-orange-500"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="1"
                            value={item.quantity}
                            onChange={(e) => {
                              const copy = [...newItems];
                              copy[idx].quantity = Number(e.target.value);
                              copy[idx].totalZar = copy[idx].quantity * copy[idx].unitPriceZar;
                              setNewItems(copy);
                            }}
                            className="w-full border border-gray-300 rounded-md px-2 py-1 text-xs text-center focus:ring-1 focus:ring-orange-500"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            value={item.unitPriceZar}
                            onChange={(e) => {
                              const copy = [...newItems];
                              copy[idx].unitPriceZar = Number(e.target.value);
                              copy[idx].totalZar = copy[idx].quantity * copy[idx].unitPriceZar;
                              setNewItems(copy);
                            }}
                            className="w-full border border-gray-300 rounded-md px-2 py-1 text-xs text-right focus:ring-1 focus:ring-orange-500"
                          />
                        </td>
                        <td className="p-2 text-right font-bold text-gray-900">
                          {formatZAR((Number(item.quantity) || 1) * (Number(item.unitPriceZar) || 0))}
                        </td>
                        <td className="p-2 text-center">
                          <button
                            type="button"
                            onClick={() => setNewItems(newItems.filter((_, i) => i !== idx))}
                            className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-end space-x-3 border-t border-gray-100 pt-4">
              <button
                type="button"
                onClick={() => setIsCreatingNew(false)}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateInvoice}
                disabled={loading}
                className="px-5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-lg text-xs shadow-xs cursor-pointer disabled:opacity-50"
              >
                {loading ? 'Creating...' : 'Create Invoice Document'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* QUICK RECORD PAYMENT MODAL */}
      {recordPaymentInvoice && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-md w-full p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-emerald-100 text-emerald-600 rounded-xl">
                  <DollarSign size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-gray-900">Update / Record Payment</h3>
                  <p className="text-xs text-gray-500">
                    INV-{recordPaymentInvoice.id.slice(0, 8).toUpperCase()} — {recordPaymentInvoice.project}
                  </p>
                </div>
              </div>
              <button onClick={() => setRecordPaymentInvoice(null)} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer">
                <X size={20} />
              </button>
            </div>

            {/* Mode Toggle: Set Total Paid vs Add Installment */}
            <div className="grid grid-cols-2 gap-2 bg-gray-100 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setPaymentMode('set');
                  setPaymentAmountInput(Number(recordPaymentInvoice.amountPaid || 0));
                }}
                className={`py-2 px-3 rounded-lg transition-colors cursor-pointer ${
                  paymentMode === 'set' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                Set Total Paid Amount
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaymentMode('add');
                  const rem = Math.max(0, recordPaymentInvoice.amount - (recordPaymentInvoice.amountPaid || 0));
                  setPaymentAmountInput(rem);
                }}
                className={`py-2 px-3 rounded-lg transition-colors cursor-pointer ${
                  paymentMode === 'add' ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                + Add New Installment
              </button>
            </div>

            {(() => {
              const prevPaid = Number(recordPaymentInvoice.amountPaid || 0);
              const invTotal = Number(recordPaymentInvoice.amount || 0);
              const inputNum = Math.max(0, Number(paymentAmountInput) || 0);
              const previewPaid = Math.min(invTotal, paymentMode === 'set' ? inputNum : prevPaid + inputNum);
              const previewBal = Math.max(0, invTotal - previewPaid);

              return (
                <div className="bg-gray-50 p-4 rounded-xl space-y-2 text-xs">
                  <div className="flex justify-between text-gray-600">
                    <span>Total Invoice Amount:</span>
                    <span className="font-bold text-gray-900">{formatZAR(invTotal)}</span>
                  </div>
                  <div className="flex justify-between text-gray-600">
                    <span>Previously Paid:</span>
                    <span className="font-bold text-gray-700">{formatZAR(prevPaid)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-800 border-t border-gray-200 pt-2 font-bold">
                    <span>Updated Total Paid:</span>
                    <span className="font-black text-emerald-700">{formatZAR(previewPaid)}</span>
                  </div>
                  <div className="flex justify-between text-gray-900 font-bold">
                    <span>Updated Balance Remaining:</span>
                    <span className="text-amber-800 font-black">{formatZAR(previewBal)}</span>
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleRecordPaymentSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  {paymentMode === 'set' ? 'Total Amount Paid to Date (ZAR)' : 'Additional Payment Received (ZAR)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={paymentAmountInput}
                  onChange={(e) => setPaymentAmountInput(Number(e.target.value))}
                  placeholder="0.00"
                  className="w-full border border-gray-300 rounded-xl px-3.5 py-2.5 text-sm font-bold focus:ring-2 focus:ring-emerald-500 text-emerald-800"
                />
                <p className="text-[11px] text-gray-500 mt-1">
                  {paymentMode === 'set'
                    ? 'Directly sets the total partially paid amount on this invoice and updates the Project Statement.'
                    : 'Adds this new payment installment to the previously paid amount and updates the Project Statement.'}
                </p>
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => setRecordPaymentInvoice(null)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-5 py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Saving...' : '💾 Save Payment Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PAYMENT REMINDER & MULTI-RECIPIENT MODAL */}
      {reminderModalInvoice && (() => {
        const inv = reminderModalInvoice;
        const invNo = `INV-${inv.id.slice(0, 8).toUpperCase()}`;
        const balanceDue = Math.max(0, Number(inv.amount || 0) - Number(inv.amountPaid || 0));
        const daysOverdue = Number(inv.daysOverdue || 0);
        const isOverdue = (inv.status || '').toUpperCase() !== 'PAID' && daysOverdue > 0;
        const autoRemindOn = inv.autoRemind !== false;
        const primaryClientEmail = inv.clientEmail?.trim() || '';
        const canResetToPrimary =
          Boolean(primaryClientEmail) &&
          isValidStrictEmail(primaryClientEmail) &&
          (reminderRecipients.length !== 1 ||
            reminderRecipients[0]?.toLowerCase() !== primaryClientEmail.toLowerCase());
        const isSubmitting = reminderActionLoading !== null;

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="reminder-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) handleCloseReminderModal();
            }}
            className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          >
            <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl max-w-lg w-full p-6 space-y-5 my-8">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-gray-100 pb-4">
                <div className="flex items-center space-x-3 min-w-0">
                  <div className="p-2.5 bg-orange-50 text-orange-600 rounded-xl border border-orange-100 shrink-0">
                    <Bell className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 id="reminder-modal-title" className="text-base font-black text-gray-900">
                      Payment Reminder &amp; Recipients
                    </h3>
                    <p className="text-xs text-gray-500 truncate" title={`${invNo} · ${inv.project}`}>
                      <span className="font-mono font-bold text-orange-600">{invNo}</span> · {inv.project}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCloseReminderModal}
                  disabled={isSubmitting}
                  aria-label="Close modal"
                  className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg cursor-pointer disabled:opacity-40"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Invoice Snapshot Bar */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Client</div>
                    <div className="font-bold text-gray-900 truncate" title={inv.clientName}>
                      {inv.clientName}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Balance Due</div>
                    <div className="font-black text-amber-800 text-sm">{formatZAR(balanceDue)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Due Status</div>
                    <div className="flex items-center flex-wrap gap-1.5 mt-0.5">
                      <span className={isOverdue ? 'text-rose-700 font-bold' : 'text-gray-700 font-semibold'}>
                        {inv.dueDate
                          ? new Date(inv.dueDate).toLocaleDateString('en-ZA', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })
                          : inv.paymentTerms || 'Due on Receipt'}
                      </span>
                      {isOverdue && (
                        <span className="bg-rose-100 text-rose-800 px-1.5 py-0.5 rounded text-[9px] font-extrabold">
                          {daysOverdue}d OVERDUE
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">Auto-Remind</div>
                    <div className="mt-0.5">
                      <span
                        className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          autoRemindOn
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                      >
                        {autoRemindOn ? <Bell className="w-2.5 h-2.5" /> : <BellOff className="w-2.5 h-2.5" />}
                        <span>{autoRemindOn ? 'ON' : 'PAUSED'}</span>
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-gray-200 pt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mr-1">
                    Attached PDFs:
                  </span>
                  <span className="inline-flex items-center space-x-1 bg-orange-50 text-orange-800 border border-orange-200 rounded-md px-2 py-0.5 text-[10px] font-bold">
                    <FileText className="w-3 h-3 text-orange-600" />
                    <span>Tax Invoice PDF</span>
                  </span>
                  <span className="inline-flex items-center space-x-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-md px-2 py-0.5 text-[10px] font-bold">
                    <FileText className="w-3 h-3 text-amber-600" />
                    <span>Project Statement PDF</span>
                  </span>
                </div>
              </div>

              {/* Interactive Multi-Email Recipient Manager */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="reminder-email-input"
                    className="block text-xs font-bold text-gray-700"
                  >
                    Reminder Recipients{' '}
                    <span className="text-[11px] font-semibold text-gray-400">
                      ({reminderRecipients.length}/{MAX_REMINDER_RECIPIENTS})
                    </span>
                  </label>
                  {canResetToPrimary && (
                    <button
                      type="button"
                      onClick={handleResetReminderRecipients}
                      disabled={isSubmitting}
                      className="inline-flex items-center space-x-1 text-[11px] font-bold text-orange-600 hover:text-orange-700 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset to Client Primary</span>
                    </button>
                  )}
                </div>

                {/* Recipient Chips */}
                <div className="min-h-[44px] p-2.5 bg-white border border-gray-200 rounded-xl flex flex-wrap items-center gap-1.5">
                  {reminderRecipients.length > 0 ? (
                    reminderRecipients.map((email) => (
                      <span
                        key={email}
                        className="inline-flex items-center gap-1.5 bg-slate-100 text-slate-800 border border-slate-200 rounded-full px-2.5 py-1 text-xs font-medium max-w-full"
                      >
                        <span className="truncate">{email}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveReminderEmail(email)}
                          disabled={isSubmitting}
                          aria-label={`Remove ${email}`}
                          className="text-slate-400 hover:text-rose-600 font-bold leading-none cursor-pointer disabled:opacity-40"
                        >
                          ×
                        </button>
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-gray-400 italic px-1">
                      No reminder recipients listed yet — add an email address below.
                    </span>
                  )}
                </div>

                {/* Add Email Input + Button */}
                <div className="flex items-center gap-2">
                  <input
                    id="reminder-email-input"
                    type="text"
                    value={reminderEmailInput}
                    disabled={isSubmitting}
                    onChange={(e) => {
                      setReminderEmailInput(e.target.value);
                      if (reminderModalError) setReminderModalError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                        e.preventDefault();
                        handleAddReminderEmails();
                      }
                    }}
                    placeholder="Add email(s), e.g. accounts@company.co.za — press Enter or comma"
                    className="flex-1 min-w-0 border border-gray-300 rounded-lg px-3 py-2 text-xs bg-white focus:ring-2 focus:ring-orange-500 disabled:bg-gray-50"
                  />
                  <button
                    type="button"
                    onClick={handleAddReminderEmails}
                    disabled={isSubmitting || !reminderEmailInput.trim()}
                    className="shrink-0 inline-flex items-center space-x-1 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-lg text-xs transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {/* Inline Validation Error */}
                {reminderModalError && (
                  <div
                    role="alert"
                    className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-800 flex items-center space-x-2"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{reminderModalError}</span>
                  </div>
                )}

                {/* Subtle Helper Note */}
                <p className="text-[11px] text-gray-500 leading-relaxed">
                  All listed recipients will receive both manual and automated scheduled reminders (with Tax Invoice &amp; Project Statement PDFs attached). Replies go directly to{' '}
                  <span className="font-semibold text-gray-700">isaiah@3dscanmetrics.co.za</span>.
                </p>
              </div>

              {/* Modal Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-100 pt-4">
                <button
                  type="button"
                  onClick={handleCloseReminderModal}
                  disabled={isSubmitting}
                  className="px-3.5 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-lg text-xs cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveReminderRecipients}
                  disabled={isSubmitting}
                  className="px-3.5 py-2 bg-white hover:bg-gray-50 text-slate-800 font-bold border border-gray-300 rounded-lg text-xs shadow-2xs transition-colors cursor-pointer disabled:opacity-50"
                >
                  {reminderActionLoading === 'save' ? 'Saving...' : 'Save Recipients'}
                </button>
                <button
                  type="button"
                  onClick={handleSaveAndSendReminder}
                  disabled={isSubmitting}
                  className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors inline-flex items-center space-x-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {reminderActionLoading === 'send' ? 'Sending Reminder...' : 'Save & Send Reminder Now'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* DISPATCH EMAIL MODAL WITH CC & ATTACHMENTS */}
      {emailModalInvoice && (
        <SendEmailModal
          type="invoice"
          documentId={emailModalInvoice.id}
          defaultToEmail={emailModalInvoice.clientEmail || ''}
          defaultClientName={emailModalInvoice.contactName || emailModalInvoice.clientName}
          defaultProject={emailModalInvoice.project}
          onClose={() => setEmailModalInvoice(null)}
        />
      )}
    </div>
  );
}
