import os
import sys

# Supabase credentials from .env
SUPABASE_URL = "https://jwzfqxydfyhlmhltuzur.supabase.co"
SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp3emZxeHlkZnlobG1obHR1enVyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgyMTc4MTQsImV4cCI6MjA5Mzc5MzgxNH0.u-CyuzqiX_L0YiNH0b__FjaYyLC1xHpzDAIlRquKUbM"

try:
    from supabase import create_client
    supabase = create_client(SUPABASE_URL, SUPABASE_KEY)
    
    # Query users
    response = supabase.table('app_users').select('id, name, phone, role').execute()
    print("Existing users:")
    for user in response.data:
        print(f"  - {user['name']} ({user['phone']}) - Role: {user['role']}")
    
    # Check if we need to create a test user
    if len(response.data) == 0:
        print("\nNo users found. Creating a test user...")
        new_user = supabase.table('app_users').insert({
            'name': 'Admin Test',
            'phone': '9000000000',
            'password': 'admin123',
            'role': 'admin',
            'status': 'active'
        }).execute()
        print(f"Created user: {new_user.data[0]['name']} with phone: {new_user.data[0]['phone']}")
    else:
        print(f"\nTest with user: Phone={response.data[0]['phone']}")
        
except ImportError:
    print("supabase-py not installed. Installing...")
    os.system(f"{sys.executable} -m pip install supabase")
except Exception as e:
    print(f"Error: {e}")
