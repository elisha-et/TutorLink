import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The review branch must never inherit a shared project connection.
if (process.env.VERCEL_ENV === "production" &&
    (process.env.VITE_REVIEW_MODE || process.env.REVIEW_PROJECT || process.env.REVIEW_API_HOST)) {
  throw new Error("Review variables must be preview-only")
}
if (process.env.VERCEL_ENV === "preview" || ["phase-0/isolation","phase-1/howard-courses","phase-2/design"].includes(process.env.VERCEL_GIT_COMMIT_REF)) {
  const { VITE_API_URL, VITE_SUPABASE_URL, VITE_REVIEW_MODE, REVIEW_PROJECT, REVIEW_API_HOST } = process.env
  if (process.env.VERCEL_ENV !== "preview" || VITE_REVIEW_MODE !== "true" ||
      !REVIEW_PROJECT || !REVIEW_API_HOST ||
      VITE_SUPABASE_URL !== `https://${REVIEW_PROJECT}.supabase.co` ||
      VITE_API_URL !== `https://${REVIEW_API_HOST}`) {
    throw new Error("Review connections are incomplete")
  }
}

export default defineConfig({
  plugins: [react()],
})
