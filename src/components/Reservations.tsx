import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { EmptyState } from './ui/empty-state';
import { PageHead, Modal, SectionTitle } from './molecules';
import { can, localDateTime, type Capability, type Role } from '../domain';
import { request, useStore } from '../store';

type ReservationStatus = 'Upcoming' | 'Seated' | 'Completed' | 'Cancelled';
type Reservation = {
  id: string;
  businessId: string;
  tableId: string;
  tableName: string;
  reservedFor: string;
  customerName: string;
  phone: string;
  notes: string;
  status: ReservationStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
};
type ReservationEvent = {
  id: string;
  reservationId: string;
  businessId: string;
  actorId: string;
  actorName: string;
  actorUsername: string;
  actorRole: string;
  action: 'create' | 'edit' | 'status' | 'delete';
  createdAt: string;
  before: Reservation | null;
  after: Reservation | null;
};
type Draft = Pick<Reservation, 'tableId' | 'reservedFor' | 'customerName' | 'phone' | 'notes'>;

const allowsReservations = (role: Role, capabilities?: readonly Capability[]) =>
  capabilities ? capabilities.includes('manageReservations') : can(role, 'manageReservations');
const statusOrder: Record<ReservationStatus, number> = { Upcoming: 0, Seated: 1, Completed: 2, Cancelled: 3 };
const sortReservations = (rows: Reservation[]) =>
  [...rows].sort((a, b) => statusOrder[a.status] - statusOrder[b.status] || a.reservedFor.localeCompare(b.reservedFor));
const localInput = (value: string | Date) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const statusTone = (status: ReservationStatus) =>
  status === 'Completed' ? 'good' : status === 'Cancelled' ? 'bad' : status === 'Seated' ? 'info' : 'warn';

function ReservationManager({ business, rows, setRows }: { business: string; rows: Reservation[]; setRows: (rows: Reservation[]) => void }) {
  const s = useStore();
  const tables = s.data.tables.filter((table) => table.enabled && !table.archived);
  const [editing, setEditing] = useState<Reservation | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>({ tableId: '', reservedFor: '', customerName: '', phone: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = rows.filter((row) => row.status === 'Upcoming' || row.status === 'Seated').length;

  const startNew = () => {
    setEditing('new');
    setError('');
    setDraft({ tableId: tables[0]?.id || '', reservedFor: localInput(new Date(Date.now() + 60 * 60_000)), customerName: '', phone: '', notes: '' });
  };
  const startEdit = (reservation: Reservation) => {
    setEditing(reservation);
    setError('');
    setDraft({ tableId: reservation.tableId, reservedFor: localInput(reservation.reservedFor), customerName: reservation.customerName, phone: reservation.phone, notes: reservation.notes });
  };
  const send = async (path: string, method: string, body?: object) => {
    const result = await request(path, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), 'x-csrf-token': s.user.csrfToken }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return result.reservation as Reservation | undefined;
  };
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reserved = new Date(draft.reservedFor);
    if (!draft.tableId || !draft.customerName.trim() || !Number.isFinite(reserved.getTime())) {
      setError('Choose a table, customer name, and valid date and time.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const body = { tableId: draft.tableId, reservedFor: reserved.toISOString(), customerName: draft.customerName.trim(), phone: draft.phone.trim(), notes: draft.notes.trim() };
      const reservation = editing === 'new'
        ? await send(`/reservations?business=${encodeURIComponent(business)}`, 'POST', body)
        : await send(`/reservations/${encodeURIComponent(editing!.id)}?business=${encodeURIComponent(business)}`, 'PUT', body);
      if (reservation) setRows(sortReservations(editing === 'new' ? [...rows, reservation] : rows.map((row) => row.id === reservation.id ? reservation : row)));
      setEditing(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reservation could not be saved.');
    } finally {
      setBusy(false);
    }
  };
  const changeStatus = async (reservation: Reservation, status: ReservationStatus) => {
    setBusy(true);
    setError('');
    try {
      const updated = await send(`/reservations/${encodeURIComponent(reservation.id)}/status?business=${encodeURIComponent(business)}`, 'POST', { status });
      if (updated) setRows(sortReservations(rows.map((row) => row.id === updated.id ? updated : row)));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reservation status could not be changed.');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (reservation: Reservation) => {
    setBusy(true);
    setError('');
    try {
      await request(`/reservations/${encodeURIComponent(reservation.id)}?business=${encodeURIComponent(business)}`, { method: 'DELETE', headers: { 'x-csrf-token': s.user.csrfToken } });
      setRows(rows.filter((row) => row.id !== reservation.id));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The reservation could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  return <>
    <div className="reservation-tools">
      <div><strong>{active} active</strong><small>Upcoming and seated reservations</small></div>
      <Button variant="primary" onClick={startNew}><Plus aria-hidden="true" /> New reservation</Button>
    </div>
    {error && <p className="alert bad" role="alert">{error}</p>}
    {editing && <form aria-label="Reservation details" onSubmit={save}>
      <div className="form-grid">
        <label className="field"><span>Date &amp; time</span><input type="datetime-local" required value={draft.reservedFor} onChange={(event) => setDraft({ ...draft, reservedFor: event.target.value })} /></label>
        <label className="field"><span>Table</span><select required value={draft.tableId} onChange={(event) => setDraft({ ...draft, tableId: event.target.value })}><option value="">Select a table</option>{tables.map((table) => <option key={table.id} value={table.id}>{table.name}</option>)}</select></label>
        <label className="field"><span>Customer name</span><input required maxLength={100} value={draft.customerName} onChange={(event) => setDraft({ ...draft, customerName: event.target.value })} /></label>
        <label className="field"><span>Phone (optional)</span><input maxLength={40} value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} /></label>
        <label className="field full"><span>Notes</span><textarea maxLength={500} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
      </div>
      <div className="form-actions"><Button type="button" onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" type="submit" disabled={busy}>{editing === 'new' ? 'Create reservation' : 'Save reservation'}</Button></div>
    </form>}
    {rows.length ? <div className="admin-table-wrap reservation-table"><table className="admin-table" aria-label="Reservations"><thead><tr><th>Date &amp; time</th><th>Customer</th><th>Table</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rows.map((reservation) => <tr key={reservation.id}>
      <td><strong>{localDateTime(reservation.reservedFor)}</strong><small>{reservation.notes || 'No notes'}</small></td>
      <td><strong>{reservation.customerName}</strong><small>{reservation.phone || 'No phone'}</small></td>
      <td>{reservation.tableName}</td>
      <td><Badge tone={statusTone(reservation.status)}>{reservation.status}</Badge></td>
      <td><div className="row-actions">
        {reservation.status === 'Upcoming' && <Button size="sm" disabled={busy} aria-label={`Seat ${reservation.customerName}`} onClick={() => void changeStatus(reservation, 'Seated')}>Seat</Button>}
        {reservation.status === 'Seated' && <Button size="sm" disabled={busy} aria-label={`Complete ${reservation.customerName}`} onClick={() => void changeStatus(reservation, 'Completed')}>Complete</Button>}
        {(reservation.status === 'Upcoming' || reservation.status === 'Seated') && <Button size="sm" variant="danger" disabled={busy} aria-label={`Cancel ${reservation.customerName}`} onClick={() => void changeStatus(reservation, 'Cancelled')}>Cancel</Button>}
        <Button size="sm" aria-label={`Edit ${reservation.customerName}`} onClick={() => startEdit(reservation)}>Edit</Button>
        <Button size="sm" variant="danger" disabled={busy} aria-label={`Delete ${reservation.customerName}`} onClick={() => void remove(reservation)}>Delete</Button>
      </div></td>
    </tr>)}</tbody></table></div> : <EmptyState title="No reservations yet"><p>Create a reservation to reserve a table for a guest.</p></EmptyState>}
  </>;
}

export function ReservationBanner() {
  const { business, role, user } = useStore();
  const allowed = allowsReservations(role, user.capabilities);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Reservation[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!allowed || business === 'all') return;
    let current = true;
    request(`/reservations?business=${encodeURIComponent(business)}`)
      .then((result) => { if (current) { setRows(sortReservations(result.reservations as Reservation[])); setError(''); } })
      .catch((reason) => { if (current) setError(reason instanceof Error ? reason.message : 'Reservations could not be loaded.'); });
    return () => { current = false; };
  }, [allowed, business, open]);

  if (!allowed || business === 'all') return null;
  const active = rows.filter((row) => row.status === 'Upcoming' || row.status === 'Seated').length;
  return <>
    <button type="button" className="reservation-banner" aria-haspopup="dialog" aria-label={`Reservations, ${active} active`} onClick={() => setOpen(true)}>
      <span className="reservation-banner-icon"><CalendarDays aria-hidden="true" /></span>
      <span><strong>{active} active {active === 1 ? 'reservation' : 'reservations'}</strong><small>Upcoming and seated · Open reservations</small></span>
      <span aria-hidden="true">Manage →</span>
    </button>
    {error && !open && <p className="alert bad" role="alert">{error}</p>}
    {open && <Modal title="Reservations" className="wide reservation-modal" onClose={() => setOpen(false)}><ReservationManager business={business} rows={rows} setRows={setRows} /></Modal>}
  </>;
}

export function ReservationsPage() {
  const { business, role, user } = useStore();
  const allowed = allowsReservations(role, user.capabilities);
  const [events, setEvents] = useState<ReservationEvent[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!allowed || business === 'all') return;
    let current = true;
    request(`/reservations/history?business=${encodeURIComponent(business)}`)
      .then((result) => { if (current) { setEvents(result.events as ReservationEvent[]); setError(''); } })
      .catch((reason) => { if (current) setError(reason instanceof Error ? reason.message : 'Reservation history could not be loaded.'); });
    return () => { current = false; };
  }, [allowed, business]);

  const detail = (event: ReservationEvent) => {
    if (event.action === 'create') return `Created for ${event.after?.tableName || 'table'}`;
    if (event.action === 'delete') return `Removed ${event.before?.tableName || 'table'} record`;
    if (event.action === 'status') return `${event.before?.status || '—'} → ${event.after?.status || '—'}`;
    return `Updated ${event.after?.tableName || 'table'} · ${event.after ? localDateTime(event.after.reservedFor) : ''}`;
  };

  return <>
    <PageHead eyebrow="Service" title="Reservation history" description="An immutable ledger of every reservation create, edit, status, and delete action." />
    {business === 'all' && <p className="alert">Select one business to view reservation history.</p>}
    {error && <p className="alert bad" role="alert">{error}</p>}
    <Card>
      <SectionTitle title="Ledger events" meta={`${events.length} recorded`} />
      {events.length ? <div className="admin-table-wrap reservation-history"><table className="admin-table" aria-label="Reservation history"><thead><tr><th>When</th><th>Action</th><th>Customer</th><th>Status</th><th>Actor</th><th>Details</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}>
        <td>{localDateTime(event.createdAt)}</td>
        <td><Badge tone={event.action === 'delete' ? 'bad' : event.action === 'create' ? 'good' : event.action === 'status' ? 'warn' : 'info'}>{event.action[0].toUpperCase() + event.action.slice(1)}</Badge></td>
        <td>{event.after?.customerName || event.before?.customerName || '—'}</td>
        <td>{event.after?.status || event.before?.status || 'Deleted'}</td>
        <td><strong>{event.actorName}</strong><small>{event.actorUsername} · {event.actorRole}</small></td>
        <td>{detail(event)}</td>
      </tr>)}</tbody></table></div> : business !== 'all' && <p className="muted">No reservation history yet.</p>}
    </Card>
  </>;
}
