import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Truck,
  XCircle,
  ShieldCheck,
} from 'lucide-react';

const STATUS_STYLES = {
  available: 'bg-forest-50 text-forest-700 border-forest-200',
  requested: 'bg-urgency-light text-urgency-dark border-amber-200',
  reserved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  in_transit: 'bg-sky-50 text-sky-800 border-sky-200',
  completed: 'bg-slate-100 text-slate-700 border-slate-200',
  expired: 'bg-slate-100 text-slate-500 border-slate-200',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',

  pending: 'bg-urgency-light text-urgency-dark border-amber-200',
  approved: 'bg-forest-50 text-forest-700 border-forest-200',
  rejected: 'bg-rose-50 text-rose-700 border-rose-200',

  awaiting_volunteer: 'bg-urgency-light text-urgency-dark border-amber-200',
  claimed: 'bg-forest-50 text-forest-700 border-forest-200',
  picked_up: 'bg-sky-50 text-sky-800 border-sky-200',
  delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',

  verified: 'bg-forest-50 text-forest-700 border-forest-200',
};

const LABELS = {
  available: 'Available',
  requested: 'Requested',
  reserved: 'Reserved',
  in_transit: 'In Transit',
  completed: 'Completed',
  expired: 'Expired',
  cancelled: 'Cancelled',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Declined',
  awaiting_volunteer: 'Needs Riding Savior',
  claimed: 'Riding Savior Claimed',
  picked_up: 'En Route',
  delivered: 'Delivered',
  verified: 'Verified',
};

export function StatusBadge({ status, customLabel }) {
  const style = STATUS_STYLES[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  const label = customLabel || LABELS[status] || status;

  let Icon = Clock;
  if (['available', 'approved', 'completed', 'delivered', 'verified', 'reserved'].includes(status)) {
    Icon = status === 'verified' ? ShieldCheck : CheckCircle2;
  } else if (['in_transit', 'picked_up', 'claimed'].includes(status)) {
    Icon = Truck;
  } else if (['rejected', 'cancelled'].includes(status)) {
    Icon = XCircle;
  } else if (['pending', 'requested', 'awaiting_volunteer'].includes(status)) {
    Icon = AlertTriangle;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {label}
    </span>
  );
}
