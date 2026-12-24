import { hostedDirectory, readHosted } from './hosted.js'

export const directory = hostedDirectory('staging')
export const stage = readHosted('staging')
