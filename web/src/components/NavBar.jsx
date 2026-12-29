import Notifications from "./Notifications";
import {useState} from "react";
import {Link, NavLink, useLocation, useNavigate} from "react-router-dom";
import {Sun,Moon,Menu,X} from "lucide-react";
import {useTheme} from "../contexts/ThemeContext";
import {useAuth} from "../auth";

export default function NavBar(){
  const {user,switchRole,logout}=useAuth();
  const {theme,toggleTheme}=useTheme();
  const [open,setOpen]=useState(false);
  const [err,error]=useState("");
  const location=useLocation();
  const nav=useNavigate();
  const role=user?.activeRole||user?.role;
  const other=role==="student"?"tutor":"student";
  const dark=theme==="dark";
  async function change(exit){
    try {
      if(exit) await logout();
      else await switchRole(other);
      setOpen(false);nav("/");
    }catch{error("Please try again.");}
  }
  return <header onKeyDown={e=>{if(e.key==="Escape") setOpen(false);}}>
    <div className="mast">
      <Link className="brand" to="/" onClick={()=>setOpen(false)}>TutorLink</Link>
      <nav aria-label="Main" id="site-menu" className={open?"open":""} onClick={()=>setOpen(false)}>
        {role&&<NavLink end to="/">Dashboard</NavLink>}
        {role==="tutor"&&<NavLink to="/tutor/availability">Availability</NavLink>}
        {role!=="tutor"&&<NavLink to="/browse">Find a Tutor</NavLink>}
        {role?<><NavLink to={`/${role}/requests`}>My requests</NavLink><NavLink to={`/${role}/profile`}>My profile</NavLink>
          {user.roles?.includes(other)&&<button onClick={()=>change(false)}>Switch to {other}</button>}</>:
          <Link aria-current={location.hash==="#how"?"location":undefined} to="/#how">How it Works</Link>}
      </nav>
      <div className="tools">
        {role&&<Notifications key={user.id} closeMenu={()=>setOpen(false)}/>}
        <button className="icon" onClick={toggleTheme} aria-label={dark?"Use light mode":"Use dark mode"}>{dark?<Sun/>:<Moon/>}</button>
        {role?<button onClick={()=>change(true)}>Log out</button>:<><Link className="login" to="/login">Log in</Link><Link to="/register" className="btn btn-primary">Get started</Link></>}
        <button className="icon hamburger" aria-label="Menu" aria-controls="site-menu" aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button>
      </div>
    </div>{err&&<p role="alert">{err}</p>}
  </header>;
}
