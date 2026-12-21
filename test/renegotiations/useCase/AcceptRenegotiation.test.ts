import { Box, Deposit, Loan, Member, Renegotiation } from "../../../src"
import { AcceptRenegotiation } from "../../../src/useCase"
import { getDataMenos30Dias } from "../../testUtils"

function validLoanForRenegotiation() {
    const member = new Member('fake')
    const box = new Box()
    box.joinMember(member)

    const input = {
        approved: true,
        member,
        date: getDataMenos30Dias().toString(),
        totalValue: { value: 10 },
        valueRequested: { value: 10 },
        remainingAmount: { value: 10 },
        fees: { value: 0 },
        interest: { value: 0 },
        box,
        description: 'fake',
        approvals: 1,
        memberName: member.memberName,
        requiredNumberOfApprovals: 0,
        billingDates: [ getDataMenos30Dias().toString() ],
        uid: 'uid',
        listOfMembersWhoHaveAlreadyApproved: [ member],
        payments: []
    }

    const loan = Loan.fromBox(input)

    return {
        loan,
        box,
        member
    }
}

describe('AcceptRenegotiation Test', () => {
    it('cannot continue because member has not owner this loan', () => {
        const { loan, box } = validLoanForRenegotiation()
        const fraudster = new Member('fraudster')

        const renege = Renegotiation.create(loan)
        expect(() => AcceptRenegotiation(
            box,
            renege,
            fraudster,
            {
                installmentOptions: 3,
                newTotalValue: 15
            }
        )).toThrow('You are not the owner of this loan')
    })

    it('cannot continue because have invalid input', () => {
        const { loan, box } = validLoanForRenegotiation()
        const fraudster = new Member('fraudster')

        const renege = Renegotiation.create(loan)
        expect(() => AcceptRenegotiation(
            box,
            renege,
            fraudster,
            {
                installmentOptions: 0,
                newTotalValue: 0
            }
        )).toThrow('Invalid input')
    })

    it('should accept and conclud all proccess', () => {
        const { loan, box, member } = validLoanForRenegotiation()
        box['loans'] = [loan]
        const renege = Renegotiation.create(loan)
        const { newLoan, reneg: proposal } = AcceptRenegotiation(
            box,
            renege,
            member,
            {
                installmentOptions: 3,
                newTotalValue: 15
            }
        )

        expect(box._loans).toHaveLength(1)
        expect(proposal['status']).toBe('FINISHED')

        expect(newLoan['installments']).toBe(3)
        expect(newLoan._totalValue).toBe(15)
        expect(newLoan._remainingAmount).toBe(15)
        expect(box.balance).toBe(0)
    })

    it.each([5, 10, 15])('does not move cash when replacing debt with %s', (newTotalValue) => {
        const { loan, box, member } = validLoanForRenegotiation()
        box['loans'] = [loan]
        box.deposit(new Deposit({ member, value: 37.5 }))
        const balanceBefore = box.balance

        const { newLoan } = AcceptRenegotiation(
            box,
            Renegotiation.create(loan),
            member,
            { installmentOptions: 3, newTotalValue }
        )

        expect(box.balance).toBe(balanceBefore)
        expect(box._loans).toEqual([newLoan])
        expect(newLoan._remainingAmount).toBe(newTotalValue)
        expect(newLoan._isDisbursed).toBe(false)
    })

    it('should round the renegotiated total to cents', () => {
        const { loan, box, member } = validLoanForRenegotiation()
        box['loans'] = [loan]
        const { newLoan } = AcceptRenegotiation(
            box,
            Renegotiation.create(loan),
            member,
            {
                installmentOptions: 5,
                newTotalValue: 1478.87808
            }
        )

        expect(newLoan._totalValue).toBe(1478.88)
    })
})
