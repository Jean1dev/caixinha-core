import { InstallmentScheduleItem, Loan } from "../../loans/Loan";
import { roundToCents } from "../../utils";
import { Box } from "../Box";

export type LoanSituation = 'PENDING_APPROVAL' | 'REFUSED' | 'OPEN' | 'PAID_OFF'

export interface LoanReportItem {
    uid: string
    memberName: string
    memberEmail: string | null
    description: string
    date: Date
    situation: LoanSituation
    refusedReason: string | null
    valueRequested: number
    totalValue: number
    totalPaid: number
    remainingAmount: number
    installmentsCount: number
    paidInstallments: number
    nextBillingDate: Date | null
    isOverdue: boolean
    overdueDays: number
    installments: InstallmentScheduleItem[]
}

export interface LoansReportSummary {
    open: number
    paidOff: number
    pendingApproval: number
    refused: number
    overdue: number
    // Money totals count only approved loans (open + paid off).
    valueRequested: number
    totalValue: number
    totalPaid: number
    remainingAmount: number
}

export interface LoansByBoxReport {
    loans: LoanReportItem[]
    summary: LoansReportSummary
}

export interface ReportLoansByBoxOptions {
    today?: Date
    timeZone?: string
    situations?: LoanSituation[]
}

export function getLoanSituation(loan: Loan): LoanSituation {
    if (loan._isPaidOff) return 'PAID_OFF'
    if (loan.isRefused) return 'REFUSED'
    if (!loan.isApproved) return 'PENDING_APPROVAL'
    return 'OPEN'
}

function toReportItem(loan: Loan, today: Date, timeZone: string): LoanReportItem {
    const situation = getLoanSituation(loan)
    const installments = loan.installmentsSchedule(today, timeZone)
    const totalPaid = roundToCents(installments.reduce((sum, i) => sum + i.paidAmount, 0))
    const overdueDays = situation === 'OPEN' ? loan.calculateOverdueDays(today, timeZone) : 0

    return {
        uid: loan.UUID,
        memberName: loan._member.memberName,
        memberEmail: loan._member._email || null,
        description: loan._description ?? '',
        date: loan._date,
        situation,
        refusedReason: loan._refusedReason?._reason ?? null,
        valueRequested: loan.value,
        totalValue: loan._totalValue,
        totalPaid,
        remainingAmount: roundToCents(Math.max(loan._totalValue - totalPaid, 0)),
        installmentsCount: installments.length,
        paidInstallments: installments.filter(i => i.status === 'paid').length,
        nextBillingDate: situation === 'PAID_OFF' ? null : loan.nextUnpaidBillingDate,
        isOverdue: overdueDays > 0,
        overdueDays,
        installments
    }
}

export function summarizeLoans(loans: LoanReportItem[]): LoansReportSummary {
    const approved = loans.filter(l => l.situation === 'OPEN' || l.situation === 'PAID_OFF')
    const sum = (pick: (l: LoanReportItem) => number) =>
        roundToCents(approved.reduce((acc, l) => acc + pick(l), 0))

    return {
        open: loans.filter(l => l.situation === 'OPEN').length,
        paidOff: loans.filter(l => l.situation === 'PAID_OFF').length,
        pendingApproval: loans.filter(l => l.situation === 'PENDING_APPROVAL').length,
        refused: loans.filter(l => l.situation === 'REFUSED').length,
        overdue: loans.filter(l => l.isOverdue).length,
        valueRequested: sum(l => l.valueRequested),
        totalValue: sum(l => l.totalValue),
        totalPaid: sum(l => l.totalPaid),
        remainingAmount: sum(l => l.remainingAmount)
    }
}

// Lists every loan of a box (open and paid off, plus pending and refused
// requests) with its installments, newest first, and a summary of the list.
export default function ReportLoansByBox(box: Box, options: ReportLoansByBoxOptions = {}): LoansByBoxReport {
    const today = options.today ?? new Date()
    const timeZone = options.timeZone ?? 'America/Sao_Paulo'

    const loans = box._loans
        .map(loan => toReportItem(loan, today, timeZone))
        .filter(item => !options.situations || options.situations.includes(item.situation))
        .sort((a, b) => b.date.getTime() - a.date.getTime())

    return { loans, summary: summarizeLoans(loans) }
}
