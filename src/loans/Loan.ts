import { Box } from "../boxes/Box"
import DomainError from "../error/DomainError"
import { Member } from "../members/Member"
import { Payment } from "../payment/Payment"
import { generateUUID, getCalendarDayNumber, stringToDate } from "../utils"
import { BankReceipt } from "../valueObjects/BankReceipt"
import { DecimalValue } from "../valueObjects/DecimalValue"
import { RefusedReason } from "./RefusedReason"
import { CreateLoanInput, FromBoxInput } from "./loan.types"

// Shortfall accepted on a non-final installment before it is treated as unpaid.
// The difference stays in the remaining amount and is due with the last installment.
export const INSTALLMENT_SHORTFALL_TOLERANCE_IN_CENTS = 100

export type InstallmentStatus = 'paid' | 'partial' | 'pending' | 'overdue'

export interface InstallmentScheduleItem {
    number: number
    billingDate: Date
    value: number
    paidAmount: number
    remainingAmount: number
    status: InstallmentStatus
    // Negative when the installment is past due, 0 on the due day.
    daysUntilDue: number
}

export class Loan {
    private readonly member: Member
    private readonly memberName: string
    private readonly date: Date
    private listOfMembersWhoHaveAlreadyApproved: Member[]
    private billingDates: Date[]
    private payments: Payment[]
    private readonly valueRequested: DecimalValue
    private totalValue: DecimalValue
    private remainingAmount: DecimalValue
    private readonly box: Box
    private readonly interest: DecimalValue
    private readonly fees: DecimalValue
    private readonly requiredNumberOfApprovals: number
    private approvals: number
    private approved: boolean
    private readonly description: string
    private uid: string
    private readonly bankReceipt: BankReceipt
    private isPaidOff: boolean
    private installments: number
    private refusedReason: RefusedReason
    private disbursed: boolean
    private readonly originLoanUid?: string

    constructor(input: CreateLoanInput) {
        this.approved = false
        this.member = input.member
        this.date = input.date || new Date()
        this.valueRequested = DecimalValue.from(input.valueRequested)
        this.fees = DecimalValue.from(input.fees || 0)
        this.interest = DecimalValue.from(input.interest || 0)
        this.box = input.box
        this.approvals = 0
        this.description = input.description
        this.payments = []
        this.uid = generateUUID()
        this.installments = input.installments
        this.disbursed = false
        this.originLoanUid = input.originLoanUid

        if (!input.skipValidate)
            this.validate(true)

        this.memberName = this.member.memberName
        this.requiredNumberOfApprovals = this.box.totalMembers
        this.listOfMembersWhoHaveAlreadyApproved = []

        this.generateBillingDates()
        this.calculateTotalValue()
        this.calculateRemainingAmount()
    }

    public static createRenegotiated(input: CreateLoanInput, approvers: Member[]): Loan {
        const loan = new Loan({ ...input, skipValidate: true })
        loan.approved = true
        loan.approvals = approvers.length
        loan.listOfMembersWhoHaveAlreadyApproved = [...approvers]
        loan.disbursed = false
        return loan
    }

    public static fromBox(input: FromBoxInput): Loan {
        const l = new Loan({
            member: input.member,
            valueRequested: input.valueRequested.value,
            fees: input.fees.value,
            interest: input.interest.value,
            box: input.box,
            description: input.description,
            skipValidate: true,
            date: stringToDate(input.date),
            originLoanUid: input.originLoanUid
        })

        l.payments = input.payments
        l.installments = input.installments
        l.isPaidOff = input.isPaidOff
        l.uid = input.uid
        l.approvals = input.approvals
        l.approved = input.approved
        l.listOfMembersWhoHaveAlreadyApproved = input.listOfMembersWhoHaveAlreadyApproved
        l.billingDates = input.billingDates.map(billDate => (new Date(billDate)))
        l.totalValue = DecimalValue.from(input?.totalValue?.value || 0)
        l.remainingAmount = DecimalValue.from(input?.remainingAmount?.value || 0)
        l.disbursed = input.disbursed ?? input.approved

        if (input.refusedReason) {
            l.refusedReason = RefusedReason.fromJson(input.refusedReason)
        }
        return l
    }

    public refuse(reason: string, member: Member): boolean {
        if (this._isPaidOff || this.approved)
            return false

        if (!this.box.memberIsOnThisBox(member)) 
            return false

        this.refusedReason = new RefusedReason(member, reason)
        return true
    }

    public memberCanCanceledThisLoan(member: Member): boolean {
        if (this._member._email !== member._email)
            return false

        if (this._isPaidOff || this.approved == false)
            return true

        return false
    }

    public thisMemberCanCanceledThisLoan(): boolean {
        if (this._isPaidOff || this.approved == false)
            return true

        return false
    }

    public addPayment(payment: Payment) {
        const paymentMember = payment._member.memberName
        if (this.memberName != paymentMember)
            throw new DomainError('Payment member not apply for this Loan')

        if (!this.approved)
            throw new DomainError('This loan is not approved yet')

        if (payment._value <= 0)
            throw new DomainError('Payment cannot be 0 or lower')

        const today = new Date()
        if (today > this.lastDayForPay)
            throw new DomainError('Cannot make payment on overdue loan')

        this.payments.push(payment)
        this.box.sumInCurrentBalance(payment._value)
        this.calculateRemainingAmount()
    }

    public addApprove(hosApprove: Member) {
        if (!this.box.memberIsOnThisBox(hosApprove)) {
            throw new DomainError('This member cannot approve this loan because he is no member of this box')
        }

        if (this.refusedReason) {
            throw new DomainError('This loan is refused')
        }

        this.addMemberWhoApproved(hosApprove)
        this.approvals++
        if (this.approvals >= this.requiredNumberOfApprovals) {
            this.approved = true
            this.completeLoan()
        }
    }

    private addMemberWhoApproved(memberApproved: Member) {
        const exists = this.listOfMembersWhoHaveAlreadyApproved.map(m => m.memberName).includes(memberApproved.memberName)
        if (exists)
            throw new DomainError('This member have already approve this loan')

        this.listOfMembersWhoHaveAlreadyApproved.push(memberApproved)
    }

    private calculateRemainingAmount() {
        const totalPayments = this.payments.reduce(
            (acumulator, payment) => acumulator + payment._value, 0
        )

        if (totalPayments >= this.totalValue.val) {
            this.isPaidOff = true
        }

        this.remainingAmount = DecimalValue.from(this.totalValue.val - totalPayments)
    }

    private completeLoan() {
        this.box.makeLoan(this)
        this.calculateTotalValue()
    }

    private calculateTotalValue() {
        const valueWithFee = this.valueRequested.val * (this.interest.val / 100)
        this.totalValue = DecimalValue.from(this.valueRequested.val + valueWithFee + this.fees.val)
    }

    private generateBillingDates() {
        if (this.installments) {
            const paydays = []
            const firstPayDay = new Date(this.date.getTime() + 30 * 24 * 60 * 60 * 1000)
            for (let index = 0; index < this.installments; index++) {
                if (index == 0) {
                    paydays.push(firstPayDay)
                } else {
                    const nextPayDay = new Date(paydays[index - 1].getTime() + 30 * 24 * 60 * 60 * 1000)
                    paydays.push(nextPayDay)
                }
            }

            this.billingDates = paydays
            return
        }

        const dateIn30Days = new Date(this.date.getTime() + 30 * 24 * 60 * 60 * 1000)
        this.billingDates = [dateIn30Days]
    }

    public validate(throwIFException = false): String[] {
        const notificationMessages = []

        if (this.valueRequested.val < 0) {
            notificationMessages.push('value cannot be lower than 0')
        }

        if (this.installments && this.installments < 0) {
            notificationMessages.push('intallments cannot be lower than 0')
        }

        if (!this.member) {
            notificationMessages.push('member cannot be null')
        }

        if (!this.box) {
            notificationMessages.push('box cannot be null')
        }

        if (this.box && this.validadeIfBoxHasFunds()) {
            notificationMessages.push('box does not have enough funds')
        }

        if (this.box && !this.box.memberIsOnThisBox(this.member)) {
            notificationMessages.push('This member is not a member of this box')
        }

        if (throwIFException && notificationMessages.length > 0) {
            const errorMessage = notificationMessages.join(', ')
            throw new DomainError(errorMessage)
        }

        return notificationMessages
    }

    private validadeIfBoxHasFunds(): boolean {
        const currentBalance = this.box.balance
        if (this.valueRequested.val > currentBalance)
            return true

        return false
    }

    public get listOfBillingDates() {
        return this.billingDates
    }

    public get isApproved() {
        return this.approved
    }

    public get _value() {
        return this.valueRequested.val
    }

    public get value() {
        return this.valueRequested.val
    }

    public get _member() {
        return this.member
    }

    public get UUID() {
        return this.uid
    }

    public get _remainingAmount() {
        if (!this.remainingAmount) {
            this.calculateRemainingAmount()
        }
        return this.remainingAmount.val
    }

    public get _isPaidOff() {
        if (!this.isPaidOff)
            return false

        return this.isPaidOff
    }

    public get _date() {
        return this.date
    }

    public get _payments() {
        return this.payments
    }

    public get _totalValue() {
        return this.totalValue.val
    }

    public get lastDayForPay(): Date {
        return this.billingDates[this.billingDates.length - 1]
    }

    public get nextUnpaidBillingDate(): Date | null {
        if (!this.billingDates.length || this._isPaidOff) {
            return null
        }

        const totalValueInCents = Math.round(this._totalValue * 100)
        const totalPaidInCents = Math.round(this.totalPayments * 100)
        if (totalPaidInCents >= totalValueInCents) {
            return null
        }

        const regularInstallmentInCents = Math.round(totalValueInCents / this.billingDates.length)
        let availablePaymentInCents = totalPaidInCents

        const lastIndex = this.billingDates.length - 1
        for (let index = 0; index < lastIndex; index++) {
            if (availablePaymentInCents < regularInstallmentInCents - INSTALLMENT_SHORTFALL_TOLERANCE_IN_CENTS) {
                return this.billingDates[index]
            }
            availablePaymentInCents -= Math.min(availablePaymentInCents, regularInstallmentInCents)
        }

        return this.billingDates[lastIndex]
    }

    public calculateOverdueDays(today = new Date(), timeZone = 'America/Sao_Paulo'): number {
        const nextUnpaidBillingDate = this.nextUnpaidBillingDate
        if (!nextUnpaidBillingDate) {
            return 0
        }

        return Math.max(
            getCalendarDayNumber(today, timeZone) - getCalendarDayNumber(nextUnpaidBillingDate, timeZone),
            0
        )
    }

    // Splits the loan into its installments and allocates the payments
    // chronologically, oldest installment first. Uses the same rule as
    // nextUnpaidBillingDate: regular installments are totalValue / n, the last
    // one takes the rounding remainder, and a non-final installment counts as
    // paid when the shortfall is within INSTALLMENT_SHORTFALL_TOLERANCE_IN_CENTS.
    public installmentsSchedule(today = new Date(), timeZone = 'America/Sao_Paulo'): InstallmentScheduleItem[] {
        const count = this.billingDates?.length || 0
        if (!count) {
            return []
        }

        const totalValueInCents = Math.round(this._totalValue * 100)
        const totalPaidInCents = Math.round(this.totalPayments * 100)
        const regularInstallmentInCents = Math.round(totalValueInCents / count)
        const todayNumber = getCalendarDayNumber(today, timeZone)
        let availablePaymentInCents = this._isPaidOff
            ? Math.max(totalPaidInCents, totalValueInCents)
            : totalPaidInCents

        return this.billingDates.map((billingDate, index) => {
            const isLast = index === count - 1
            const valueInCents = isLast
                ? Math.max(totalValueInCents - regularInstallmentInCents * (count - 1), 0)
                : regularInstallmentInCents
            const paidInCents = Math.min(Math.max(availablePaymentInCents, 0), valueInCents)
            availablePaymentInCents -= paidInCents

            const fullyPaid = isLast
                ? paidInCents >= valueInCents
                : paidInCents >= valueInCents - INSTALLMENT_SHORTFALL_TOLERANCE_IN_CENTS
            const daysUntilDue = getCalendarDayNumber(billingDate, timeZone) - todayNumber

            let status: InstallmentStatus = 'pending'
            if (fullyPaid) status = 'paid'
            else if (daysUntilDue < 0) status = 'overdue'
            else if (paidInCents > 0) status = 'partial'

            return {
                number: index + 1,
                billingDate,
                value: valueInCents / 100,
                paidAmount: paidInCents / 100,
                remainingAmount: (valueInCents - paidInCents) / 100,
                status,
                daysUntilDue
            }
        })
    }

    public get _description() {
        return this.description
    }

    public get isRefused(): boolean {
        return Boolean(this.refusedReason)
    }

    public get _refusedReason(): RefusedReason | undefined {
        return this.refusedReason
    }

    public get isOverdue(): boolean {
        return this.calculateOverdueDays() > 0
    }

    public get totalPayments() {
        return this.payments.reduce((acumulator, payment) => acumulator + payment._value, 0)
    }

    public get _isDisbursed() {
        return this.disbursed
    }

    public markAsDisbursed() {
        this.disbursed = true
    }
}
