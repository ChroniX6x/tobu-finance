export async function waitForStartup(child, description, timeout) {
    let timer;
    let onMessage;
    const signal = new Promise((resolve, reject) => {
        onMessage = (message) => {
            if (message === 'startup-ready') resolve();
            if (message === 'startup-failed') reject(new Error(`${description} failed to start`));
        };
        child.on('message', onMessage);
        timer = setTimeout(() => reject(new Error(`${description} startup timed out`)), timeout);
    });
    try {
        await Promise.race([
            signal,
            child.done.then(({ code, signal }) => {
                throw new Error(`${description} exited before readiness (${code ?? signal})`);
            })
        ]);
    } finally {
        clearTimeout(timer);
        child.off('message', onMessage);
    }
}
