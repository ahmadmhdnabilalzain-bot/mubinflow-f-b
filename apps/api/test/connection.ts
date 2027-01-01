const host = process.env.MF_TEST_PG_HOST ?? 'localhost:5432'

export const ADMIN_URL = (db: string) => `postgres://mubinflow:mubinflow@${host}/${db}`
export const APP_URL = (db: string) => `postgres://mubinflow_app:mubinflow_app@${host}/${db}`
