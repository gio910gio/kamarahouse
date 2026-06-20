import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function cleanText(value: unknown) {
  return String(value || '').trim();
}

function cleanPersonalNumber(value: unknown) {
  return cleanText(value).replace(/\D/g, '').slice(0, 11);
}

function makeAuthEmail(personalNumber: string) {
  return `u${personalNumber}@example.com`;
}

function getUserRole(user: { app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> }) {
  return cleanText(user.app_metadata?.role || user.user_metadata?.role);
}

async function readCallerProfile(userClient: ReturnType<typeof createClient>, serviceClient: ReturnType<typeof createClient>, userId: string) {
  const columns = 'id, role, is_active';
  const { data, error } = await userClient
    .from('profiles')
    .select(columns)
    .eq('id', userId)
    .maybeSingle();

  if (data || !error) {
    return { data, error: null };
  }

  return serviceClient
    .from('profiles')
    .select(columns)
    .eq('id', userId)
    .maybeSingle();
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: corsHeaders,
    });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: 'Supabase function secrets არ არის დაკონფიგურირებული.' }, 500);
  }

  const authorization = request.headers.get('Authorization') || '';

  if (!authorization) {
    return jsonResponse({ error: 'ავტორიზაცია საჭიროა.' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await userClient.auth.getUser();

  if (authError || !authData.user) {
    return jsonResponse({ error: 'მომხმარებელი ვერ დადასტურდა.' }, 401);
  }

  const { data: callerProfile, error: profileError } = await readCallerProfile(userClient, serviceClient, authData.user.id);

  if (profileError) {
    return jsonResponse({ error: 'უფლება არ გაქვს.' }, 403);
  }

  const callerRole = cleanText(callerProfile?.role) || getUserRole(authData.user);
  const isAdmin = callerRole === 'admin';
  const isActive = callerProfile?.is_active !== false || isAdmin;

  if (!callerRole || !isActive) {
    return jsonResponse({ error: 'უფლება არ გაქვს.' }, 403);
  }

  const body = await request.json();
  const action = cleanText(body?.action);

  if (action === 'createUser') {
    if (!isAdmin) {
      return jsonResponse({ error: 'ახალი მომხმარებლის შექმნა მხოლოდ ადმინს შეუძლია.' }, 403);
    }

    const formUser = body?.user || {};
    const firstName = cleanText(formUser.first_name);
    const lastName = cleanText(formUser.last_name);
    const personalNumber = cleanPersonalNumber(formUser.personal_number);
    const phone = cleanText(formUser.phone);
    const email = cleanText(formUser.email).toLowerCase();
    const password = String(formUser.password || '');
    const role = cleanText(formUser.role) || 'employee';
    const pensionEnrolled = formUser.pension_enrolled === true;
    const isActive = formUser.is_active !== false;
    const allowedRoles = new Set([
      'admin',
      'director',
      'manager',
      'accountant',
      'employee',
      'warehouse_manager',
      'specialist',
    ]);

    if (personalNumber.length !== 11 || !firstName || !lastName || password.length < 6) {
      return jsonResponse({ error: 'პირადი ნომერი, სახელი, გვარი და პაროლი სწორად შეავსე.' }, 400);
    }

    if (!allowedRoles.has(role)) {
      return jsonResponse({ error: 'არჩეული როლი არასწორია.' }, 400);
    }

    const authEmail = makeAuthEmail(personalNumber);
    const fullName = `${firstName} ${lastName}`;
    const { data: createdUser, error: createError } = await serviceClient.auth.admin.createUser({
      email: authEmail,
      password,
      email_confirm: true,
      user_metadata: {
        first_name: firstName,
        last_name: lastName,
        full_name: fullName,
        phone,
        personal_number: personalNumber,
        role,
      },
    });

    if (createError || !createdUser.user) {
      return jsonResponse({ error: createError?.message || 'მომხმარებელი ვერ შეიქმნა.' }, 400);
    }

    const { error: profileSaveError } = await serviceClient.from('profiles').upsert({
      id: createdUser.user.id,
      username: authEmail,
      full_name: fullName,
      first_name: firstName,
      last_name: lastName,
      phone: phone || null,
      email: email || null,
      personal_number: personalNumber,
      role,
      is_active: isActive,
      pension_enrolled: pensionEnrolled,
    });

    if (profileSaveError) {
      return jsonResponse({ error: profileSaveError.message }, 400);
    }

    return jsonResponse({ ok: true, userId: createdUser.user.id });
  }

  if (action === 'setPassword') {
    const userId = cleanText(body?.userId);
    const password = String(body?.password || '');

    if (!userId || password.length < 6) {
      return jsonResponse({ error: 'პაროლი მინიმუმ 6 სიმბოლო უნდა იყოს.' }, 400);
    }

    if (!isAdmin && userId !== authData.user.id) {
      return jsonResponse({ error: 'სხვისი პაროლის შეცვლა მხოლოდ ადმინს შეუძლია.' }, 403);
    }

    const { error: passwordError } = await serviceClient.auth.admin.updateUserById(userId, { password });

    if (passwordError) {
      return jsonResponse({ error: passwordError.message }, 400);
    }

    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: 'უცნობი მოქმედება.' }, 400);
});
