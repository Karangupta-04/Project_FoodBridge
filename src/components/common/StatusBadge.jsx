import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  Truck,
  XCircle,
  ShieldCheck,
  Loader2,
  ScanSearch,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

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

  // Canonical independent delivery_status values
  Pending: 'bg-urgency-light text-urgency-dark border-amber-200',
  'Picked Up': 'bg-sky-50 text-sky-800 border-sky-200',
  Delivered: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Verified: 'bg-forest-50 text-forest-700 border-forest-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200',

  // Canonical independent image_comparison_status values
  comp_Pending: 'bg-slate-100 text-slate-700 border-slate-200',
  Processing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  Matched: 'bg-forest-50 text-forest-700 border-forest-200',
  'Not Matched': 'bg-rose-50 text-rose-700 border-rose-200',
  'Review Required': 'bg-amber-100 text-amber-900 border-amber-300',
  'Comparison Failed': 'bg-amber-50 text-amber-800 border-amber-200',
  'Manually Approved': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',

  // NGO Self-Pickup statuses
  pending_pickup: 'bg-urgency-light text-urgency-dark border-amber-200',
  processing: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
  review_required: 'bg-amber-100 text-amber-900 border-amber-300',
  manually_approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const COMPARISON_TRANSLATION_KEY = {
  Pending: 'compPending',
  Processing: 'compProcessing',
  Matched: 'compMatched',
  'Not Matched': 'compNotMatched',
  'Review Required': 'compReviewRequired',
  'Comparison Failed': 'compComparisonFailed',
  'Manually Approved': 'compManuallyApproved',
  Rejected: 'compRejected',
};

const DELIVERY_TRANSLATION_KEY = {
  Pending: 'delPending',
  'Picked Up': 'delPickedUp',
  Delivered: 'delDelivered',
  Verified: 'delVerified',
  Cancelled: 'delCancelled',
};

export function StatusBadge({ status, customLabel, domain = 'default' }) {
  const { t } = useLanguage();

  const styleKey =
    domain === 'comparison' && status === 'Pending' ? 'comp_Pending' : status;
  const style =
    STATUS_STYLES[styleKey] || 'bg-slate-100 text-slate-700 border-slate-200';

  let translationKey = status;
  if (domain === 'comparison' && COMPARISON_TRANSLATION_KEY[status]) {
    translationKey = COMPARISON_TRANSLATION_KEY[status];
  } else if (domain === 'delivery' && DELIVERY_TRANSLATION_KEY[status]) {
    translationKey = DELIVERY_TRANSLATION_KEY[status];
  }

  const translated = t(`statuses.${translationKey}`);
  const label =
    customLabel ||
    (translated !== `statuses.${translationKey}` ? translated : status);

  let Icon = Clock;
  if (status === 'Processing' || status === 'processing') {
    Icon = Loader2;
  } else if (status === 'Review Required' || status === 'review_required') {
    Icon = ScanSearch;
  } else if (
    status === 'Matched' ||
    status === 'Manually Approved' ||
    status === 'manually_approved'
  ) {
    Icon = Sparkles;
  } else if (
    ['available', 'approved', 'completed', 'delivered', 'Delivered', 'reserved'].includes(
      status
    )
  ) {
    Icon = CheckCircle2;
  } else if (['verified', 'Verified'].includes(status)) {
    Icon = ShieldCheck;
  } else if (['in_transit', 'picked_up', 'Picked Up', 'claimed'].includes(status)) {
    Icon = Truck;
  } else if (
    ['rejected', 'Rejected', 'Not Matched', 'failed', 'cancelled', 'Cancelled'].includes(
      status
    )
  ) {
    Icon = XCircle;
  } else if (
    [
      'pending',
      'Pending',
      'pending_pickup',
      'requested',
      'awaiting_volunteer',
      'Comparison Failed',
    ].includes(status)
  ) {
    Icon = AlertTriangle;
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${style}`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${
          status === 'Processing' || status === 'processing' ? 'animate-spin' : ''
        }`}
      />
      {label}
    </span>
  );
}
