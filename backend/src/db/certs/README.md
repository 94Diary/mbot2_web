# Supabase database CA

Public CA certificate downloaded from Supabase's HTTPS endpoint on 2026-12-11:

https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt

The PostgreSQL adapter verifies the certificate chain and connection hostname.
The certificate contains no credentials. Connection credentials belong in backend/.env.
