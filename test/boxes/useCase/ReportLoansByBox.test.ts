import { Box } from '../../../src/boxes/Box'
import { BoxJsonType } from '../../../src/boxes/box.types'
import { ReportLoansByBox } from '../../../src/useCase'

const TODAY = new Date('2026-08-10T12:00:00.000Z')

function loanJson(overrides: Record<string, unknown>) {
    return {
        approved: true,
        memberName: 'Jean',
        member: { name: 'Jean', email: 'jean@example.com' },
        interest: { value: 0 },
        fees: { value: 0 },
        valueRequested: { value: 300 },
        totalValue: { value: 300 },
        remainingAmount: { value: 300 },
        date: '2026-06-01T12:00:00.000Z',
        installments: 3,
        approvals: 2,
        requiredNumberOfApprovals: 2,
        description: 'emprestimo',
        listOfMembersWhoHaveAlreadyApproved: [],
        billingDates: [
            '2026-07-01T12:00:00.000Z',
            '2026-08-01T12:00:00.000Z',
            '2026-09-01T12:00:00.000Z'
        ],
        payments: [],
        ...overrides
    }
}

function payment(value: number) {
    return { value: { value }, date: '2026-07-01T12:00:00.000Z', description: 'pagamento' }
}

function buildBox(): Box {
    const json = {
        _id: { $oid: 'box' },
        name: 'Caixinha',
        members: [
            { name: 'Jean', email: 'jean@example.com' },
            { name: 'Ana', email: 'ana@example.com' }
        ],
        currentBalance: { value: 1000 },
        deposits: [],
        loans: [
            loanJson({ uid: 'open', payments: [payment(100)] }),
            loanJson({
                uid: 'paid-off',
                date: '2026-01-01T12:00:00.000Z',
                isPaidOff: true,
                remainingAmount: { value: 0 },
                payments: [payment(300)]
            }),
            loanJson({ uid: 'pending', approved: false, date: '2026-08-05T12:00:00.000Z' }),
            loanJson({
                uid: 'refused',
                approved: false,
                date: '2026-08-06T12:00:00.000Z',
                refusedReason: {
                    reason: 'sem saldo',
                    member: { name: 'Ana', email: 'ana@example.com' },
                    createdAt: '2026-08-06T12:00:00.000Z'
                }
            })
        ]
    }

    return Box.fromJson(json as unknown as BoxJsonType)
}

describe('ReportLoansByBox', () => {
    it('returns an empty report for a box without loans', () => {
        expect(ReportLoansByBox(new Box(), { today: TODAY })).toEqual({
            loans: [],
            summary: {
                open: 0,
                paidOff: 0,
                pendingApproval: 0,
                refused: 0,
                overdue: 0,
                valueRequested: 0,
                totalValue: 0,
                totalPaid: 0,
                remainingAmount: 0
            }
        })
    })

    it('classifies every loan, newest first', () => {
        const { loans } = ReportLoansByBox(buildBox(), { today: TODAY })

        expect(loans.map(l => [l.uid, l.situation])).toEqual([
            ['refused', 'REFUSED'],
            ['pending', 'PENDING_APPROVAL'],
            ['open', 'OPEN'],
            ['paid-off', 'PAID_OFF']
        ])
        expect(loans[0].refusedReason).toBe('sem saldo')
    })

    it('reports paid and missing installments of an open loan', () => {
        const open = ReportLoansByBox(buildBox(), { today: TODAY }).loans.find(l => l.uid === 'open')

        expect(open).toMatchObject({
            memberName: 'Jean',
            memberEmail: 'jean@example.com',
            totalPaid: 100,
            remainingAmount: 200,
            installmentsCount: 3,
            paidInstallments: 1,
            nextBillingDate: new Date('2026-08-01T12:00:00.000Z'),
            isOverdue: true,
            overdueDays: 9
        })
        expect(open.installments.map(i => i.status)).toEqual(['paid', 'overdue', 'pending'])
    })

    it('reports a paid off loan as fully paid with no next billing date', () => {
        const paidOff = ReportLoansByBox(buildBox(), { today: TODAY }).loans.find(l => l.uid === 'paid-off')

        expect(paidOff).toMatchObject({
            totalPaid: 300,
            remainingAmount: 0,
            paidInstallments: 3,
            nextBillingDate: null,
            isOverdue: false
        })
    })

    it('summarizes counts and sums money of approved loans only', () => {
        expect(ReportLoansByBox(buildBox(), { today: TODAY }).summary).toEqual({
            open: 1,
            paidOff: 1,
            pendingApproval: 1,
            refused: 1,
            overdue: 1,
            valueRequested: 600,
            totalValue: 600,
            totalPaid: 400,
            remainingAmount: 200
        })
    })

    it('filters by situation', () => {
        const report = ReportLoansByBox(buildBox(), { today: TODAY, situations: ['OPEN', 'PAID_OFF'] })

        expect(report.loans.map(l => l.uid)).toEqual(['open', 'paid-off'])
        expect(report.summary.pendingApproval).toBe(0)
    })
})
