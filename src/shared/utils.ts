export const parseJSON = <T>(str: string): T | null => {
    try {
        return JSON.parse(str) as T
    } catch (err) {
        console.warn('parseJSON error:', err)
        return null
    }
}

export const stringifyJSON = (obj: unknown): string => {
    try {
        return JSON.stringify(obj)
    } catch (err) {
        console.warn('stringifyJSON error:', err)
        return ''
    }
}
