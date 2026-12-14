const MAX_FILE_SIZE = 95 * 1024 * 1024;
const CATBOX_API_URL = 'https://catbox.moe/user/api.php';
const FIREBASE_LOOKUP_URL = 'https://identitytoolkit.googleapis.com/v1/accounts:lookup';
const encoder = new TextEncoder();

function response(body, status = 200, contentType = 'text/plain; charset=utf-8') {
    return new Response(status === 204 ? null : body, {
        status,
        headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-File-Name, X-File-Size',
            'Access-Control-Max-Age': '86400',
            'Content-Type': contentType
        }
    });
}

async function getFirebaseUid(request, apiKey) {
    const authorization = request.headers.get('Authorization') || '';
    const match = authorization.match(/^Bearer ([\w.-]+)$/);
    if (!match || !apiKey) return null;

    const result = await fetch(`${FIREBASE_LOOKUP_URL}?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: match[1] })
    });
    if (!result.ok) return null;

    const payload = await result.json();
    const firebaseUser = payload.users?.[0];
    if (!firebaseUser?.localId || firebaseUser.disabled) return null;
    return firebaseUser.localId;
}

function createCatboxMultipartStream(fileStream, fileSize, mimeType, fileName) {
    const boundary = `----PapaSend${crypto.randomUUID().replace(/-/g, '')}`;
    const prefix = encoder.encode(
        `--${boundary}\r\n` +
        'Content-Disposition: form-data; name="reqtype"\r\n\r\n' +
        'fileupload\r\n' +
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="fileToUpload"; filename="${fileName}"\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`
    );
    const suffix = encoder.encode(`\r\n--${boundary}--\r\n`);
    const reader = fileStream.getReader();
    let prefixSent = false;
    let bytesRead = 0;

    const body = new ReadableStream({
        async pull(controller) {
            if (!prefixSent) {
                prefixSent = true;
                controller.enqueue(prefix);
                return;
            }

            try {
                const chunk = await reader.read();
                if (chunk.done) {
                    if (bytesRead !== fileSize) {
                        controller.error(new Error('Upload size did not match the declared size.'));
                        return;
                    }
                    controller.enqueue(suffix);
                    controller.close();
                    return;
                }

                bytesRead += chunk.value.byteLength;
                if (bytesRead > fileSize || bytesRead > MAX_FILE_SIZE) {
                    await reader.cancel();
                    controller.error(new Error('Upload exceeded its allowed size.'));
                    return;
                }
                controller.enqueue(chunk.value);
            } catch (error) {
                controller.error(error);
            }
        },
        cancel(reason) {
            return reader.cancel(reason);
        }
    });

    return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

async function createTurnCredentials(uid, sharedSecret) {
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const username = `${expiresAt}:${uid}`;
    const key = await crypto.subtle.importKey(
        'raw',
        encoder.encode(sharedSecret),
        { name: 'HMAC', hash: 'SHA-1' },
        false,
        ['sign']
    );
    const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(username)));
    return {
        username,
        credential: btoa(String.fromCharCode(...signature)),
        expiresAt
    };
}

export default {
    async fetch(request, env) {
        if (request.method === 'OPTIONS') return response('', 204);

        const requestUrl = new URL(request.url);
        if (requestUrl.pathname === '/turn-credentials') {
            if (request.method !== 'GET') return response('Method not allowed.', 405);

            let uid;
            try {
                uid = await getFirebaseUid(request, env.FIREBASE_API_KEY);
            } catch (error) {
                console.error('Firebase token verification failed:', error);
                return response('Could not verify the Firebase sign-in. Try again.', 502);
            }
            if (!uid) return response('Sign in to Papa Send before requesting call credentials.', 401);

            try {
                const rateLimit = await env.TURN_LIMITER.limit({ key: uid });
                if (!rateLimit.success) return response('Call setup limit reached. Try again shortly.', 429);
            } catch (error) {
                console.error('Call rate-limit check failed:', error);
                return response('Call service is temporarily unavailable.', 503);
            }

            const urls = (env.TURN_SERVER_URLS || '')
                .split(/[\n,]+/)
                .map(url => url.trim())
                .filter(url => /^turns?:[^\s]+$/i.test(url));
            if (!urls.length || !env.TURN_SHARED_SECRET) {
                return response(JSON.stringify({ urls: [] }), 200, 'application/json; charset=utf-8');
            }

            try {
                const credentials = await createTurnCredentials(uid, env.TURN_SHARED_SECRET);
                return response(JSON.stringify({ urls, ...credentials }), 200, 'application/json; charset=utf-8');
            } catch (error) {
                console.error('Could not create TURN credentials:', error);
                return response('Call service is temporarily unavailable.', 503);
            }
        }

        if (requestUrl.pathname !== '/') return response('Not found.', 404);
        if (request.method !== 'POST') return response('Method not allowed.', 405);

        const mimeType = (request.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
        if (!/^(image|video|audio)\/[a-z0-9.+-]+$/i.test(mimeType)) {
            return response('Unsupported media type.', 415);
        }

        const fileSize = Number(request.headers.get('X-File-Size'));
        const contentLengthHeader = request.headers.get('Content-Length');
        const contentLength = contentLengthHeader === null ? null : Number(contentLengthHeader);
        if (!Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > MAX_FILE_SIZE ||
            (contentLength !== null && (!Number.isSafeInteger(contentLength) || contentLength !== fileSize))) {
            return response('File size is invalid or exceeds 95 MB.', 413);
        }
        if (!request.body) return response('Missing file data.', 400);

        let fileName;
        try {
            fileName = decodeURIComponent(request.headers.get('X-File-Name') || 'upload.bin');
        } catch (error) {
            return response('Invalid file name.', 400);
        }
        fileName = fileName
            .split(/[\\/]/)
            .pop()
            .replace(/[^a-z0-9._-]/gi, '_')
            .slice(0, 120) || 'upload.bin';

        let uid;
        try {
            uid = await getFirebaseUid(request, env.FIREBASE_API_KEY);
        } catch (error) {
            console.error('Firebase token verification failed:', error);
            return response('Could not verify the Firebase sign-in. Try again.', 502);
        }
        if (!uid) return response('Sign in to Papa Send before uploading.', 401);

        try {
            const rateLimit = await env.UPLOAD_LIMITER.limit({ key: uid });
            if (!rateLimit.success) return response('Upload limit reached. Try again in a minute.', 429);
        } catch (error) {
            console.error('Upload rate-limit check failed:', error);
            return response('Upload service is temporarily unavailable.', 503);
        }

        const multipart = createCatboxMultipartStream(request.body, fileSize, mimeType, fileName);
        let catboxResponse;
        try {
            catboxResponse = await fetch(CATBOX_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': multipart.contentType },
                body: multipart.body
            });
        } catch (error) {
            console.error('Catbox request failed:', error);
            return response('Could not reach Catbox. Try again later.', 502);
        }

        const catboxResult = (await catboxResponse.text()).trim();
        if (!catboxResponse.ok) {
            return response(`Catbox rejected the upload (HTTP ${catboxResponse.status}).`, 502);
        }

        try {
            const uploadedUrl = new URL(catboxResult);
            if (uploadedUrl.protocol === 'https:' && uploadedUrl.hostname === 'files.catbox.moe') {
                return response(uploadedUrl.href);
            }
        } catch (error) {
            return response('Catbox returned an invalid file URL.', 502);
        }
        return response('Catbox did not return a file URL.', 502);
    }
};
