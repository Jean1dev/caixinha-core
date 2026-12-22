import { Box } from '../../../src/boxes/Box'
import { CalculateAssetDevlopment } from '../../../src/useCase'

const member = { name: 'Ana', email: 'ana@example.com' }

interface LoanFixture {
    date: string
    value: number
    approved?: boolean
    isPaidOff?: boolean
    payments?: [string, number][]
}

function buildBox(
    deposits: [string, number][],
    loans: LoanFixture[] = [],
    performance?: { value: { value: number }, monthNumber: number, yearNumber: number }[]
): Box {
    return Box.fromJson({
        _id: { $oid: 'box' },
        name: 'Caixinha',
        members: [member],
        currentBalance: { value: 0 },
        deposits: deposits.map(([date, value]) => ({ date, value: { value }, memberName: member.name, member })),
        loans: loans.map(loan => ({
            approved: loan.approved ?? true,
            isPaidOff: loan.isPaidOff ?? false,
            memberName: member.name,
            member,
            interest: { value: 0 },
            fees: { value: 0 },
            valueRequested: { value: loan.value },
            totalValue: { value: loan.value },
            remainingAmount: { value: loan.value },
            date: loan.date,
            approvals: 1,
            requiredNumberOfApprovals: 1,
            description: 'emprestimo',
            uid: loan.date,
            listOfMembersWhoHaveAlreadyApproved: [],
            billingDates: ['2027-06-01T12:00:00.000Z'],
            installments: 1,
            payments: (loan.payments ?? []).map(([date, value]) => ({ date, value: { value }, description: '' }))
        })),
        performance
    } as any)
}

const TODAY = new Date('2026-12-21T12:00:00.000Z')
const run = (box: Box, today = TODAY) => CalculateAssetDevlopment(box, { today })
const FUTURE = (n: number) => new Array(n).fill(null)

describe('CalculateAssetDevlopment test', () => {
    it('calculates the inputs.json fixtures in their own year', () => {
        const json = require('./inputs.json')
        const today = new Date('2023-08-01T12:00:00.000Z')
        const [first, second, third] = json.map(boxJson => run(Box.fromJson(boxJson), today))

        expect(first.portfolioBalance.data).toEqual([0, 0, 25, 25, 25, 25, 25, 25, ...FUTURE(4)])
        expect(first.availableBalance.data).toEqual([0, 0, 25, 25, 25, 25, 15, 15, ...FUTURE(4)])

        expect(second.portfolioBalance.data).toEqual([0, 0, 50, 100, 100, 100, 100, 100, ...FUTURE(4)])
        expect(second.availableBalance.data).toEqual([0, 0, 50, 100, 100, 100, 90, 90, ...FUTURE(4)])

        expect(third.portfolioBalance.data).toEqual([0, 0, 50, 125.5, 125.5, 125.5, 125.5, 125.5, ...FUTURE(4)])
        expect(third.availableBalance.data).toEqual(third.portfolioBalance.data)
    })

    it('starts the caixinha backup from its whole history', () => {
        const json = require('./input2.json')
        const result = run(Box.fromJson(json), new Date('2024-02-15T12:00:00.000Z'))

        const deposits = json.deposits.reduce((sum, d) => sum + d.value.value, 0)
        const performance = json.performance.reduce((sum, p) => sum + p.value.value, 0)

        expect(result.portfolioBalance.data[1]).toBeCloseTo(deposits + performance, 2)
        expect(result.portfolioBalance.data.slice(2)).toEqual(FUTURE(10))
        expect(result.availableBalance.data.slice(2)).toEqual(FUTURE(10))
    })

    it('opens January with the balance accumulated in previous years', () => {
        const result = run(buildBox([['2025-06-10T12:00:00.000Z', 100], ['2026-03-10T12:00:00.000Z', 50]]))

        expect(result.portfolioBalance.data.slice(0, 3)).toEqual([100, 100, 150])
        expect(result.portfolioBalance.data[11]).toBe(150)
    })

    it('does not move a December deposit of last year to this December', () => {
        const result = run(buildBox([['2025-12-26T12:00:00.000Z', 100], ['2026-03-10T12:00:00.000Z', 50]]))

        expect(result.portfolioBalance.data).toEqual([100, 100, 150, 150, 150, 150, 150, 150, 150, 150, 150, 150])
    })

    it('adds performance in its own year and month only', () => {
        const result = run(buildBox(
            [['2026-01-10T12:00:00.000Z', 100]],
            [],
            [
                { value: { value: 25.5 }, monthNumber: 4, yearNumber: 2023 },
                { value: { value: 10 }, monthNumber: 6, yearNumber: 2026 }
            ]
        ))

        expect(result.portfolioBalance.data.slice(0, 7)).toEqual([125.5, 125.5, 125.5, 125.5, 125.5, 135.5, 135.5])
    })

    it('counts payments of loans that are still open', () => {
        const result = run(buildBox(
            [['2026-01-10T12:00:00.000Z', 200]],
            [{ date: '2026-02-10T12:00:00.000Z', value: 100, payments: [['2026-05-10T12:00:00.000Z', 60]] }]
        ))

        expect(result.availableBalance.data.slice(0, 5)).toEqual([200, 100, 100, 100, 160])
        expect(result.portfolioBalance.data[4]).toBe(200)
    })

    it('counts a payment in the month it was made, even for a loan taken last year', () => {
        const result = run(buildBox(
            [['2025-10-10T12:00:00.000Z', 300]],
            [{
                date: '2025-11-10T12:00:00.000Z',
                value: 100,
                isPaidOff: true,
                payments: [['2026-02-10T12:00:00.000Z', 100]]
            }]
        ))

        expect(result.availableBalance.data.slice(0, 2)).toEqual([200, 300])
    })

    it('ignores loans that were not approved', () => {
        const result = run(buildBox(
            [['2026-01-10T12:00:00.000Z', 200]],
            [{ date: '2026-02-10T12:00:00.000Z', value: 100, approved: false }]
        ))

        expect(result.availableBalance.data[1]).toBe(200)
    })

    it('uses the Sao Paulo calendar month', () => {
        // 31/03 22:00 in Brasilia is already April in UTC
        const result = run(buildBox([['2026-04-01T01:00:00.000Z', 50]]))

        expect(result.portfolioBalance.data.slice(1, 4)).toEqual([0, 50, 50])
    })

    it('leaves the months that have not happened yet empty', () => {
        const result = run(buildBox([['2026-01-10T12:00:00.000Z', 100]]), new Date('2026-03-15T12:00:00.000Z'))

        expect(result.portfolioBalance.data).toEqual([100, 100, 100, ...FUTURE(9)])
        expect(result.availableBalance.data).toEqual([100, 100, 100, ...FUTURE(9)])
    })

    it('still accepts the month number passed by older callers', () => {
        const result = CalculateAssetDevlopment(buildBox([['2020-01-10T12:00:00.000Z', 10]]), 3)

        expect(result.portfolioBalance.data).toHaveLength(12)
        expect(result.portfolioBalance.data[0]).toBe(10)
    })
})
