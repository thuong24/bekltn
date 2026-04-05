const jwt = require('jsonwebtoken');

const token = jwt.sign(
  { userId: 1, email: '323553@student.hcmute.edu.vn', role: 'Student' }, 
  'kltn_access_secret_2024_very_long_random_string', 
  { expiresIn: '1h' }
);

async function test() {
  try {
    const res = await fetch('http://localhost:5000/api/students/registrations/kltn/me', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    console.log("KLTN:", data);
  } catch (err) {
    console.log("KLTN Error:", err.message);
  }
  
  try {
    const res = await fetch('http://localhost:5000/api/students/registrations/bctt/me', {
      headers: { Authorization: `Bearer ${token}` }
    });
    const data = await res.json();
    console.log("BCTT:", data);
  } catch (err) {
    console.log("BCTT Error:", err.message);
  }
}

test();
