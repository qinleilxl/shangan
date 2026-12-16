export function localRequest(route: string, body?: object): Promise<Response>
export function pending(): Promise<boolean>
export function merge(account: string): Promise<void>
export function preferLocal(value?: boolean): void
export function installPack(file: File, progress?: (fraction: number) => void): Promise<void>
export function hasPack(): Promise<boolean>
