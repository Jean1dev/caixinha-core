import { CalendarMonth, getCalendarMonth, roundToCents } from "../../utils";
import { Box } from "../Box";

// One value per month of the current calendar year, January first. Months
// after the current one are null: they have not happened yet.
export interface OutputAssetDevelopment {
    availableBalance: {
        data: (number | null)[]
    },
    portfolioBalance: {
        data: (number | null)[]
    }
}

export interface AssetDevelopmentOptions {
    today?: Date
    timeZone?: string
}

interface DatedValue {
    value: number
    key: number
}

function monthKey({ year, month }: CalendarMonth): number {
    return year * 12 + (month - 1)
}

function sumUntil(values: DatedValue[], key: number): number {
    return values
        .filter(it => it.key <= key)
        .reduce((sum, it) => sum + it.value, 0)
}

// portfolioBalance: deposits plus performance up to the end of each month.
// availableBalance: portfolio minus approved loans plus loan payments
// received up to the end of each month. Both include everything before
// January, so January starts from the real balance, not from zero.
export default function CalculateAssetDevlopment(
    box: Box,
    options: AssetDevelopmentOptions | number = {}
): OutputAssetDevelopment {
    // Older callers pass the current month number; it carries no information.
    const { today = new Date(), timeZone = 'America/Sao_Paulo' } =
        typeof options === 'object' && options !== null ? options : {}

    const keyOf = (date: Date) => monthKey(getCalendarMonth(date, timeZone))
    const current = getCalendarMonth(today, timeZone)
    const currentKey = monthKey(current)

    const deposits: DatedValue[] = box._deposits.map(it => ({
        value: it._value,
        key: keyOf(it._date)
    }))

    const performance: DatedValue[] = (box._performance || []).map(it => ({
        value: it._value.val,
        key: monthKey({ year: it.year, month: it.month })
    }))

    const approvedLoans = box._loans.filter(it => it.isApproved)

    const loans: DatedValue[] = approvedLoans.map(it => ({
        value: it.value,
        key: keyOf(it._date)
    }))

    const payments: DatedValue[] = approvedLoans.flatMap(it =>
        it._payments.map(payment => ({
            value: payment._value,
            key: keyOf(payment._date)
        }))
    )

    const output: OutputAssetDevelopment = {
        availableBalance: { data: [] },
        portfolioBalance: { data: [] }
    }

    for (let month = 1; month <= 12; month++) {
        const key = monthKey({ year: current.year, month })

        if (key > currentKey) {
            output.portfolioBalance.data.push(null)
            output.availableBalance.data.push(null)
            continue
        }

        const portfolio = sumUntil(deposits, key) + sumUntil(performance, key)
        const available = portfolio - sumUntil(loans, key) + sumUntil(payments, key)

        output.portfolioBalance.data.push(roundToCents(portfolio))
        output.availableBalance.data.push(roundToCents(available))
    }

    return output
}
