import { AppError } from '../../../platform/errors.ts'

export const signedOut = () => new AppError(401, 'guest_signed_out', 'Sign in again')
