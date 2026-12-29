import {pilot} from "./lib/supabase";
import {MicrosoftReturn} from "./components/Microsoft";
import Availability from "./pages/Availability";
import "./schedule.css";
// src/App.jsx
import {useEffect} from "react";
import { Routes, Route, useLocation } from "react-router-dom";

import NavBar from "./components/NavBar";

import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import VerifyEmail from "./pages/VerifyEmail";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import TutorProfile from "./pages/TutorProfile";
import StudentProfile from "./pages/StudentProfile";
import HelpRequest from "./pages/HelpRequest";
import BrowseTutors from "./pages/BrowseTutors";
import ProtectedRoute from "./components/ProtectedRoute";
import TutorRequests from "./pages/TutorRequests";
import StudentRequests from "./pages/StudentRequests";
import TutorDetail from "./pages/TutorDetail";

export default function App() {
  const {pathname}=useLocation();
  useEffect(()=>{if(pathname!=="/")window.scrollTo(0,0);},[pathname]);
  return (<>
    {import.meta.env.VITE_REVIEW_MODE === "true" && <div className="review" role="note">Phase 3 preview · Synthetic profiles only · Use demo accounts and fictional photos</div>}
    <NavBar/>
    <main>
      <Routes>
        {/* Public routes */}
        <Route path="/" element={<Home />} />
        <Route path="/browse" element={<BrowseTutors />} />
        <Route path="/tutors/:tutor_id" element={<TutorDetail />} />
        {pilot&&<Route path="/auth/microsoft/return" element={<MicrosoftReturn/>}/>}
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        <Route path="/tutor/availability" element={<ProtectedRoute needRole="tutor"><Availability/></ProtectedRoute>}/>
        <Route
          path="/tutor/profile"
          element={
            <ProtectedRoute needRole="tutor">
              <TutorProfile />
            </ProtectedRoute>
          }
        />
        <Route
          path="/tutor/requests"
          element={
            <ProtectedRoute needRole="tutor">
              <TutorRequests />
            </ProtectedRoute>
          }
        />

        {/* Student routes */}
        <Route
          path="/student/profile"
          element={
            <ProtectedRoute needRole="student">
              <StudentProfile />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/request"
          element={
            <ProtectedRoute needRole="student">
              <HelpRequest />
            </ProtectedRoute>
          }
        />
        <Route
          path="/student/requests"
          element={
            <ProtectedRoute needRole="student">
              <StudentRequests />
            </ProtectedRoute>
          }
        />
      </Routes>
    </main>
    <footer className="end">TutorLink · Independent peer tutoring for Howard students. Unaffiliated with Howard University.</footer>
    </>
  );
}
