import { Box } from '../../src/boxes/Box'
import { INSTALLMENT_SHORTFALL_TOLERANCE_IN_CENTS, Loan } from '../../src/loans/Loan'
import { FromBoxInput } from '../../src/loans/loan.types'
import { Member } from '../../src/members/Member'
import { Payment } from '../../src/payment/Payment'

const TODAY = new Date('2026-08-10T12:00:00.000Z')

function loanWith({
    total = 300,
    billingDates,
    payments = [],
    isPaidOff
}: {
    total?: number
    billingDates: string[]
    payments?: number[]
    isPaidOff?: boolean
}) {
    const member = new Member('parcelado')
    const box = new Box()
    box.joinMember(member)

    const input: FromBoxInput = {
        approved: true,
        member,
        date: '2026-06-01T12:00:00.000Z',
        totalValue: { value: total },
        valueRequested: { value: total },
        remainingAmount: { value: total },
        fees: { value: 0 },
        interest: { value: 0 },
        box,
        description: 'parcelado',
        approvals: 1,
        memberName: member.memberName,
        requiredNumberOfApprovals: 1,
        billingDates,
        uid: 'uid',
        listOfMembersWhoHaveAlreadyApproved: [member],
        payments: payments.map(value => new Payment({ member, value })),
        installments: billingDates.length,
        isPaidOff
    }

    return Loan.fromBox(input)
}

const THREE_DATES = [
    '2026-07-01T12:00:00.000Z',
    '2026-08-01T12:00:00.000Z',
    '2026-09-01T12:00:00.000Z'
]

describe('Loan.installmentsSchedule', () => {
    it('allocates payments oldest installment first', () => {
        const loan = loanWith({ billingDates: THREE_DATES, payments: [100, 50] })

        const schedule = loan.installmentsSchedule(TODAY)

        expect(schedule.map(i => [i.number, i.value, i.paidAmount, i.remainingAmount, i.status])).toEqual([
            [1, 100, 100, 0, 'paid'],
            [2, 100, 50, 50, 'overdue'],
            [3, 100, 0, 100, 'pending']
        ])
        expect(schedule.map(i => i.daysUntilDue)).toEqual([-40, -9, 22])
    })

    it('marks a partially paid installment that is not due yet as partial', () => {
        const loan = loanWith({ billingDates: THREE_DATES, payments: [200, 50] })

        expect(loan.installmentsSchedule(TODAY).map(i => i.status)).toEqual(['paid', 'paid', 'partial'])
    })

    it('puts the rounding remainder on the last installment', () => {
        const loan = loanWith({ total: 100, billingDates: THREE_DATES })

        const values = loan.installmentsSchedule(TODAY).map(i => i.value)

        expect(values).toEqual([33.33, 33.33, 33.34])
    })

    it('accepts a shortfall within the tolerance on a non-final installment', () => {
        const shortfall = INSTALLMENT_SHORTFALL_TOLERANCE_IN_CENTS / 100
        const loan = loanWith({ billingDates: THREE_DATES, payments: [100 - shortfall] })

        const [first] = loan.installmentsSchedule(TODAY)

        expect(first.status).toBe('paid')
        expect(first.remainingAmount).toBe(shortfall)
    })

    it('does not accept a shortfall on the last installment', () => {
        const loan = loanWith({ billingDates: THREE_DATES, payments: [299.5] })

        expect(loan.installmentsSchedule(TODAY).map(i => i.status)).toEqual(['paid', 'paid', 'partial'])
    })

    it('treats every installment of a paid off loan as paid', () => {
        const loan = loanWith({ billingDates: THREE_DATES, payments: [10], isPaidOff: true })

        expect(loan.installmentsSchedule(TODAY).every(i => i.status === 'paid')).toBe(true)
    })

    it('agrees with nextUnpaidBillingDate and calculateOverdueDays', () => {
        for (const payments of [[], [100], [150], [99.5], [250], [300]]) {
            const loan = loanWith({ billingDates: THREE_DATES, payments })
            const firstUnpaid = loan.installmentsSchedule(TODAY).find(i => i.status !== 'paid')

            expect(firstUnpaid?.billingDate ?? null).toEqual(loan.nextUnpaidBillingDate)
            expect(Math.max(-(firstUnpaid?.daysUntilDue ?? 0), 0)).toBe(loan.calculateOverdueDays(TODAY))
        }
    })

    it('treats a due date equal to today as not overdue', () => {
        const loan = loanWith({ billingDates: ['2026-08-10T15:00:00.000Z'] })

        const [only] = loan.installmentsSchedule(TODAY)

        expect(only.daysUntilDue).toBe(0)
        expect(only.status).toBe('pending')
    })
})
