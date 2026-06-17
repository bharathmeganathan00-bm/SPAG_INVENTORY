import os
import sys

# Read Supabase credentials from environment variables. NEVER hardcode keys here.
#   PowerShell:  $env:VITE_SUPABASE_URL="https://xxxx.supabase.co"; $env:VITE_SUPABASE_ANON_KEY="..."
#   bash:        export VITE_SUPABASE_URL=...; export VITE_SUPABASE_ANON_KEY=...
SUPABASE_URL = os.environ.get("VITE_SUPABASE_URL")
SUPABASE_KEY = os.environ.get("VITE_SUPABASE_ANON_KEY")

if not SUPABASE_URL or not SUPABASE_KEY:
    print("Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY environment variables first.")
    sys.exit(1)

try:
    from supabase import create_client
    supabase = create_client(SUPABASE_URL, SUPABASE_KEY)

    # Read-only listing of users. This script does NOT create users or touch passwords.
    response = supabase.table('app_users').select('id, name, phone, role, status').execute()
    print("Existing users:")
    for user in response.data:
        print(f"  - {user['name']} ({user['phone']}) - Role: {user['role']} - {user['status']}")

    if len(response.data) == 0:
        print("\nNo users found. Create users from the app's Users screen, not this script.")
except ImportError:
    print("supabase-py not installed. Run: pip install supabase")
except Exception as e:
    print(f"Error: {e}")
