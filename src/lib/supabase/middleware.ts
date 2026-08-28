import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

function isMissingRefreshTokenError(error: unknown) {
  if (!error || typeof error !== 'object') return false;

  const authError = error as { name?: string; message?: string; code?: string };
  return (
    authError.name === 'AuthApiError' &&
    (authError.code === 'refresh_token_not_found' ||
      authError.message?.includes('Invalid Refresh Token') ||
      authError.message?.includes('Refresh Token Not Found'))
  );
}

function isSupabaseAuthCookie(name: string) {
  return /^sb-.+-auth-token(?:\.\d+)?$/.test(name);
}

function clearSupabaseAuthCookies(request: NextRequest, response: NextResponse) {
  request.cookies.getAll().forEach(({ name }) => {
    if (!isSupabaseAuthCookie(name)) return;

    response.cookies.set(name, '', { path: '/', maxAge: 0 });
  });
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const userResult = await supabase.auth
    .getUser()
    .catch((error) => {
      if (!isMissingRefreshTokenError(error)) {
        throw error;
      }

      return { data: { user: null }, error };
    });

  const {
    data: { user },
    error,
  } = userResult;
  const hasStaleSession = isMissingRefreshTokenError(error);

  if (hasStaleSession) {
    clearSupabaseAuthCookies(request, supabaseResponse);
  }

  // Protected routes — redirect to login if not authenticated
  const isProtectedRoute =
    request.nextUrl.pathname.startsWith('/dashboard') ||
    request.nextUrl.pathname.startsWith('/editor');

  if (!user && isProtectedRoute) {
    const url = request.nextUrl.clone();
    url.pathname = '/auth/login';
    const redirectResponse = NextResponse.redirect(url);

    if (hasStaleSession) {
      clearSupabaseAuthCookies(request, redirectResponse);
    }

    return redirectResponse;
  }

  // If logged in and hitting auth pages, redirect to dashboard
  const isAuthRoute = request.nextUrl.pathname.startsWith('/auth');
  if (user && isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
