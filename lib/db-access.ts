import { sql } from "drizzle-orm"
import { db } from "./db"
import { normalizeProjectEmail, type UserIdentity } from "./project-permissions"

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Action<T> = (tx: Transaction) => Promise<T>

// Roles and Clerk identity must expire on both commit and rollback, including on pooled connections.
export function withUserDb<T>(user: UserIdentity, action: Action<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`set local role ghosty_web`)
    await tx.execute(sql`select set_config('ghosty.user_id', ${user.userId}, true),
      set_config('ghosty.email', ${normalizeProjectEmail(user.primaryEmail) ?? ""}, true)`)
    return action(tx)
  })
}

export function withOwnerDb<T>(userId: string, action: Action<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`set local role ghosty_manage`)
    await tx.execute(sql`select set_config('ghosty.user_id', ${userId}, true)`)
    return action(tx)
  })
}

export function withDispatchDb<T>(action: Action<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`set local role ghosty_dispatch`)
    return action(tx)
  })
}

export function withWorkerDb<T>(action: Action<T>) {
  return db.transaction(async tx => {
    await tx.execute(sql`set local role ghosty_worker`)
    return action(tx)
  })
}
