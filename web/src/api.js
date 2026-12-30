import axios from "axios";

const BASE_URL = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000";

export const api = axios.create({ baseURL: BASE_URL });

// attach/remove token on the axios instance
export function setToken(token) {
  if (token) {
    api.defaults.headers.common["Authorization"] = `Bearer ${token}`;
  } else {
    delete api.defaults.headers.common["Authorization"];
  }
}

// Supabase owns session persistence. Remove the old redundant copy.
localStorage.removeItem("token");

export async function searchTutors({ course, day, at, minutes, verifiedOnly = false } = {}) {
  const params = new URLSearchParams();
  if (course) params.append("course", course);
  if(day){
    params.set("day",day);
    if(at!=="")params.set("at",at);
    params.set("minutes",minutes);
  }
  if (verifiedOnly) params.append("verified_only", "true");
  
  const query = params.toString() ? `?${params.toString()}` : "";
  const response = await api.get(`/tutors/search${query}`);
  return response.data;
}

/**
 * Get a specific tutor's details by ID
 * @param {string} tutorId - The tutor's UUID
 * @returns {Promise<object>}
 */
export async function getTutor(tutorId) {
  const response = await api.get(`/tutors/${tutorId}`);
  return response.data;
}

/**
 * Get contact information for an accepted help request
 * @param {string} requestId - The help request UUID
 * @param {"student"|"tutor"} peer - The other participant. Both use the tutor’s meeting link.
 */
export async function getContactInfo(requestId,peer) {
  const {data} = await api.get(`/help-requests/${requestId}/contact`);
  return peer ? {...data[peer],scheduling_link:data.tutor?.scheduling_link} : data;
}
