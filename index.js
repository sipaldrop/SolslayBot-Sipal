const axios = require('axios');
const chalk = require('chalk');
const Table = require('cli-table3');
const fs = require('fs');
const crypto = require('crypto');
const bs58 = require('bs58');
const nacl = require('tweetnacl');
const https = require('https');
const { HttpsProxyAgent } = require('https-proxy-agent');
const { SocksProxyAgent } = require('socks-proxy-agent');
const { Keypair } = require('@solana/web3.js');

// Suppress TLS warning for proxy connections (not an error)
process.removeAllListeners('warning');
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

// ==================== BANNER ====================
console.log(chalk.blue(`
               / \\
              /   \\
             |  |  |
             |  |  |
              \\  \\
             |  |  |
             |  |  |
              \\   /
               \\ /
`));
console.log(chalk.bold.cyan('    ======SIPAL AIRDROP======'));
console.log(chalk.bold.cyan('  =====SIPAL SOLSLAY V1.0====='));
console.log('');

// ==================== FILE MANAGEMENT ====================
const CONFIG = JSON.parse(fs.readFileSync('./config.json', 'utf-8'));
let ACCOUNTS = [];
let TOKENS = {};
let DEVICE_FINGERPRINTS = {};

const loadAccounts = () => {
    try {
        if (fs.existsSync('./accounts.json')) {
            ACCOUNTS = JSON.parse(fs.readFileSync('./accounts.json', 'utf-8'));
        }
    } catch (e) {
        console.log(chalk.red('[ERROR] Failed to load accounts.json'));
        process.exit(1);
    }
};

const loadTokens = () => {
    try {
        if (fs.existsSync('./tokens.json')) {
            TOKENS = JSON.parse(fs.readFileSync('./tokens.json', 'utf-8'));
        }
    } catch (e) {
        TOKENS = {};
    }
};

const saveTokens = () => {
    fs.writeFileSync('./tokens.json', JSON.stringify(TOKENS, null, 2));
};

const loadFingerprints = () => {
    try {
        if (fs.existsSync('./device_fingerprints.json')) {
            DEVICE_FINGERPRINTS = JSON.parse(fs.readFileSync('./device_fingerprints.json', 'utf-8'));
        }
    } catch (e) {
        DEVICE_FINGERPRINTS = {};
    }
};

const saveFingerprints = () => {
    fs.writeFileSync('./device_fingerprints.json', JSON.stringify(DEVICE_FINGERPRINTS, null, 2));
};

// ==================== DEVICE FINGERPRINT GENERATOR ====================
const USER_AGENTS = [
    { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36', brand: '"Not(A:Brand";v="8", "Chromium";v="144", "Google Chrome";v="144"', platform: 'Windows' },
    { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', brand: '"Not(A:Brand";v="8", "Chromium";v="143", "Google Chrome";v="143"', platform: 'Windows' },
    { ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36', brand: '"Not(A:Brand";v="8", "Chromium";v="142", "Google Chrome";v="142"', platform: 'Windows' },
    { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36', brand: '"Not(A:Brand";v="8", "Chromium";v="144", "Google Chrome";v="144"', platform: 'macOS' },
    { ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', brand: '"Not(A:Brand";v="8", "Chromium";v="143", "Google Chrome";v="143"', platform: 'macOS' },
];

const SCREEN_RESOLUTIONS = ['1920x1080', '2560x1440', '1366x768', '1440x900', '1536x864', '1680x1050'];
const HARDWARE_CONCURRENCY = [4, 8, 12, 16];
const DEVICE_MEMORY = [4, 8, 16, 32];

const generateDeterministicFingerprint = (walletAddress) => {
    const hash = crypto.createHash('sha256').update(walletAddress).digest('hex');
    
    const uaIndex = parseInt(hash.substring(0, 8), 16) % USER_AGENTS.length;
    const screenIndex = parseInt(hash.substring(8, 16), 16) % SCREEN_RESOLUTIONS.length;
    const hwIndex = parseInt(hash.substring(16, 24), 16) % HARDWARE_CONCURRENCY.length;
    const memIndex = parseInt(hash.substring(24, 32), 16) % DEVICE_MEMORY.length;
    
    const selectedUA = USER_AGENTS[uaIndex];
    
    return {
        deviceId: hash.substring(0, 32),
        userAgent: selectedUA.ua,
        secChUa: selectedUA.brand,
        secChUaPlatform: `"${selectedUA.platform}"`,
        screenResolution: SCREEN_RESOLUTIONS[screenIndex],
        hardwareConcurrency: HARDWARE_CONCURRENCY[hwIndex],
        deviceMemory: DEVICE_MEMORY[memIndex],
        canvasHash: hash.substring(32, 48),
        webglHash: hash.substring(48, 64)
    };
};

const getOrCreateFingerprint = (walletAddress) => {
    if (!DEVICE_FINGERPRINTS[walletAddress]) {
        DEVICE_FINGERPRINTS[walletAddress] = generateDeterministicFingerprint(walletAddress);
        saveFingerprints();
    }
    return DEVICE_FINGERPRINTS[walletAddress];
};

// ==================== UTILITY FUNCTIONS ====================
const randomDelay = (base, variation = CONFIG.behavior.delayVariation) => {
    const min = base * (1 - variation);
    const max = base * (1 + variation);
    return Math.floor(Math.random() * (max - min + 1) + min);
};

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const microPause = async () => {
    const pause = Math.floor(Math.random() * (CONFIG.timing.microPause.max - CONFIG.timing.microPause.min) + CONFIG.timing.microPause.min);
    await sleep(pause);
};

const randomRequestDelay = async () => {
    const delay = Math.floor(Math.random() * (CONFIG.timing.requestDelay.max - CONFIG.timing.requestDelay.min) + CONFIG.timing.requestDelay.min);
    await sleep(delay);
};

const log = (accountName, level, message) => {
    const timestamp = new Date().toLocaleTimeString();
    const prefix = `[${timestamp}] [${accountName}]`;
    switch (level) {
        case 'info': console.log(chalk.cyan(`${prefix} ${message}`)); break;
        case 'success': console.log(chalk.green(`${prefix} ✔ ${message}`)); break;
        case 'warning': console.log(chalk.yellow(`${prefix} ⚠ ${message}`)); break;
        case 'error': console.log(chalk.red(`${prefix} ✖ ${message}`)); break;
        default: console.log(`${prefix} ${message}`);
    }
};

const formatTime = (ms) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m ${seconds % 60}s`;
    return `${seconds}s`;
};

// ==================== PROXY MANAGEMENT ====================
const createProxyAgent = (proxyUrl) => {
    if (!proxyUrl) return null;
    
    try {
        if (proxyUrl.startsWith('socks')) {
            return new SocksProxyAgent(proxyUrl);
        } else {
            return new HttpsProxyAgent(proxyUrl);
        }
    } catch (e) {
        console.log(chalk.yellow(`[PROXY] Failed to create proxy agent: ${e.message}`));
        return null;
    }
};

// ==================== WALLET SIGNATURE ====================
const signMessage = (privateKey, message) => {
    try {
        let secretKey;
        if (typeof privateKey === 'string') {
            secretKey = bs58.decode(privateKey);
        } else {
            secretKey = privateKey;
        }
        const messageBytes = new TextEncoder().encode(message);
        const signature = nacl.sign.detached(messageBytes, secretKey);
        // Return base64 encoded signature (as per HAR file)
        return Buffer.from(signature).toString('base64');
    } catch (e) {
        throw new Error(`Failed to sign message: ${e.message}`);
    }
};

const generateNonce = () => {
    // Nonce format based on HAR analysis:
    // [timestamp_12] + [domain_identifier_8] + [random_24] = 44 chars
    // timestamp = current time in ms as hex (12 chars)
    // domain = "sols" in hex = 736f6c73 (8 chars)
    // random = 12 random bytes = 24 hex chars
    const timestamp = Date.now().toString(16).padStart(12, '0');
    const domainId = Buffer.from('sols').toString('hex'); // "736f6c73"
    const randomPart = crypto.randomBytes(12).toString('hex'); // 24 hex chars
    return timestamp + domainId + randomPart;
};

const getWalletAddress = (privateKey) => {
    try {
        let secretKey;
        if (typeof privateKey === 'string') {
            secretKey = bs58.decode(privateKey);
        } else {
            secretKey = privateKey;
        }
        const keypair = Keypair.fromSecretKey(secretKey);
        return keypair.publicKey.toBase58();
    } catch (e) {
        throw new Error(`Failed to get wallet address: ${e.message}`);
    }
};

// ==================== API CLIENT ====================
class SolSlayClient {
    constructor(account) {
        this.account = account;
        this.walletAddress = account.walletAddress || getWalletAddress(account.privateKey);
        this.fingerprint = getOrCreateFingerprint(this.walletAddress);
        this.proxyAgent = createProxyAgent(account.proxy);
        this.actionCount = 0;
        this.lastActionTime = Date.now();
        this.sessionToken = null;
        
        // Create axios instance with proxy support
        const axiosConfig = {
            baseURL: CONFIG.baseUrl,
            timeout: 30000,
            headers: this.getHeaders(),
            withCredentials: true
        };
        
        if (this.proxyAgent) {
            axiosConfig.httpsAgent = this.proxyAgent;
            axiosConfig.httpAgent = this.proxyAgent;
        }
        
        this.axiosInstance = axios.create(axiosConfig);
        
        // Add request interceptor to include wallet address in body
        this.axiosInstance.interceptors.request.use((config) => {
            // Add wallet address to POST body if not already present
            if (config.method === 'post' && config.data) {
                if (typeof config.data === 'object' && !config.data.address) {
                    config.data.address = this.walletAddress;
                }
            }
            return config;
        });
    }

    getHeaders(referer = '/') {
        const headers = {
            'accept': '*/*',
            'accept-language': 'en-US,en;q=0.9,id;q=0.8',
            'content-type': 'application/json',
            'origin': CONFIG.baseUrl,
            'referer': `${CONFIG.baseUrl}${referer}`,
            'sec-ch-ua': this.fingerprint.secChUa,
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': this.fingerprint.secChUaPlatform,
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
            'user-agent': this.fingerprint.userAgent
        };
        
        // Add Authorization header with Bearer token if we have a session token
        if (this.sessionToken) {
            headers['authorization'] = `Bearer ${this.sessionToken}`;
        }
        
        return headers;
    }

    async checkSessionLimit() {
        if (this.actionCount >= CONFIG.behavior.maxActionsPerSession) {
            log(this.getName(), 'warning', `Session limit reached (${this.actionCount} actions). Cooling down...`);
            await sleep(CONFIG.behavior.sessionCooldown);
            this.actionCount = 0;
        }
        this.actionCount++;
    }

    async exponentialBackoff(fn, retries = CONFIG.retry.maxRetries, silent = false) {
        let delay = CONFIG.retry.baseDelay;
        for (let i = 0; i < retries; i++) {
            try {
                return await fn();
            } catch (e) {
                if (i === retries - 1) throw e;
                if (e.response && (e.response.status === 401 || e.response.status === 403)) {
                    throw e;
                }
                // Silent retry - no spam logs
                await sleep(randomDelay(delay));
                delay = Math.min(delay * 2, CONFIG.retry.maxDelay);
            }
        }
    }

    getName() {
        return this.account.name || this.walletAddress.substring(0, 8);
    }

    // Connect wallet - sign message and get session
    async connectWallet() {
        
        // Generate message format: "Confirm you own this wallet:\nMessage: <nonce>"
        // Nonce format: [timestamp_hex_12chars] + [domain_8chars] + [random_24chars] = 44 chars
        const nonce = generateNonce();
        const message = `Confirm you own this wallet:\nMessage: ${nonce}`;
        
        try {
            const signature = signMessage(this.account.privateKey, message);
            
            const requestBody = {
                address: this.walletAddress,
                signature: signature,
                message: message
            };
            
            // Authenticate with signature - endpoint from HAR: /api/auth/player-token
            const response = await this.axiosInstance.post('/api/auth/player-token', requestBody, {
                headers: this.getHeaders('/dashboard')
            });
            
            if (response.data.success && response.data.token) {
                this.sessionToken = response.data.token;
                const expiresIn = response.data.expiresIn || 14400; // 4 hours default
                TOKENS[this.walletAddress] = {
                    token: this.sessionToken,
                    expiry: Date.now() + (expiresIn * 1000)
                };
                saveTokens();
                log(this.getName(), 'success', `🔐 Connected (${formatTime(expiresIn * 1000)})`);
                return true;
            }
            
            return false;
        } catch (e) {
            return false;
        }
    }

    async warmupSession() {
        // Check if we have a valid token
        if (TOKENS[this.walletAddress]?.token && TOKENS[this.walletAddress]?.expiry > Date.now()) {
            this.sessionToken = TOKENS[this.walletAddress].token;
        }
        
        for (const page of CONFIG.dummyPages.slice(0, 2)) {
            await microPause();
            try {
                await this.axiosInstance.get(page, {
                    headers: this.getHeaders(page)
                });
            } catch (e) {
                // Ignore errors
            }
            await randomRequestDelay();
        }
    }

    async getUserInfo() {
        await this.checkSessionLimit();
        await microPause();
        
        return await this.exponentialBackoff(async () => {
            const response = await this.axiosInstance.get(CONFIG.endpoints.user, {
                headers: this.getHeaders('/faucet'),
                params: { address: this.walletAddress }
            });
            return response.data;
        });
    }

    async getFaucetStatus() {
        await this.checkSessionLimit();
        await microPause();
        
        return await this.exponentialBackoff(async () => {
            const response = await this.axiosInstance.get(CONFIG.endpoints.faucet.status, {
                headers: this.getHeaders('/faucet'),
                params: { address: this.walletAddress }
            });
            return response.data;
        });
    }

    async claimFaucet() {
        await this.checkSessionLimit();
        await microPause();
        
        return await this.exponentialBackoff(async () => {
            const response = await this.axiosInstance.post(CONFIG.endpoints.faucet.claim, 
                { address: this.walletAddress }, 
                { headers: this.getHeaders('/faucet') }
            );
            return response.data;
        });
    }

    async startQuest(questId) {
        await this.checkSessionLimit();
        await microPause();
        
        // No retry for quests - if already done, we just report it
        const response = await this.axiosInstance.post(
            `${CONFIG.endpoints.quests.start}/${questId}`, 
            { address: this.walletAddress },
            { headers: this.getHeaders('/quests') }
        );
        return response.data;
    }

    async claimQuest(questId) {
        await this.checkSessionLimit();
        await microPause();
        
        // No retry for quests - if already done, we just report it
        const response = await this.axiosInstance.post(
            `${CONFIG.endpoints.quests.claim}/${questId}`, 
            { address: this.walletAddress },
            { headers: this.getHeaders('/quests') }
        );
        return response.data;
    }
}

// ==================== ACCOUNT STATE TRACKER ====================
class AccountState {
    constructor(account) {
        this.account = account;
        this.client = new SolSlayClient(account);
        this.name = this.client.getName();
        
        this.localCoins = 0;
        this.solanaCoins = 0;
        this.xp = 0;
        this.initialCoins = 0;
        this.faucetNextClaim = 0;
        this.questsCompleted = [];
        this.dailyQuestsDone = false;
        this.socialQuestsDone = false;
        this.onChainDone = false;
        this.nextRunTime = Date.now();
        this.tokenExpiry = null;
        this.lastError = null;
        this.isRunning = false;
    }

    async initialize() {
        try {
            // Try to connect wallet first
            const connected = await this.client.connectWallet();
            if (connected && TOKENS[this.client.walletAddress]) {
                this.tokenExpiry = TOKENS[this.client.walletAddress].expiry;
            }
            
            await this.client.warmupSession();
            await randomRequestDelay();
            
            const userInfo = await this.client.getUserInfo();
            if (userInfo.success && userInfo.user) {
                this.localCoins = userInfo.user.localCoinsBalance || 0;
                this.solanaCoins = userInfo.user.solanaCoinsBalance || 0;
                this.xp = userInfo.user.xp || 0;
                if (this.initialCoins === 0) {
                    this.initialCoins = this.localCoins;
                }
                log(this.name, 'success', `💰 Balance: ${this.localCoins} SLY`);
                return true;
            }
            return false;
        } catch (e) {
            log(this.name, 'error', `Failed to initialize: ${e.message}`);
            this.lastError = e.message;
            return false;
        }
    }

    async runFaucet() {
        try {
            if (Date.now() < this.faucetNextClaim) {
                const waitTime = formatTime(this.faucetNextClaim - Date.now());
                log(this.name, 'info', `⏳ Faucet cooldown: ${waitTime}`);
                return false;
            }

            log(this.name, 'info', '💧 Claiming faucet...');
            await randomRequestDelay();
            
            const result = await this.client.claimFaucet();
            
            if (result.success) {
                this.localCoins = result.newBalance || this.localCoins + (result.amount || 50);
                this.faucetNextClaim = Date.now() + (result.nextClaimIn * 1000 || CONFIG.timing.faucetCooldown);
                log(this.name, 'success', `💧 Faucet +${result.amount || 50} SLY → Balance: ${this.localCoins}`);
                return true;
            } else {
                if (result.nextClaimIn) {
                    this.faucetNextClaim = Date.now() + (result.nextClaimIn * 1000);
                    log(this.name, 'info', `⏳ Faucet cooldown: ${formatTime(result.nextClaimIn * 1000)}`);
                } else {
                    log(this.name, 'info', '⏳ Faucet on cooldown');
                }
                return false;
            }
        } catch (e) {
            const status = e.response?.status;
            if (status === 429) {
                // Rate limited - set cooldown
                this.faucetNextClaim = Date.now() + CONFIG.timing.faucetCooldown;
                log(this.name, 'info', '⏳ Faucet cooldown: 1h');
            } else {
                log(this.name, 'info', '⏳ Faucet not ready');
            }
            return false;
        }
    }

    async runQuests() {
        let completedCount = 0;
        let skippedCount = 0;
        
        log(this.name, 'info', '📋 Processing quests...');
        
        for (const questId of CONFIG.questIds) {
            try {
                await randomRequestDelay();
                
                const startResult = await this.client.startQuest(questId);
                
                if (startResult.success) {
                    const waitTime = startResult.quest?.waitTimeSeconds || 10;
                    await sleep(randomDelay(waitTime * 1000));
                    
                    await microPause();
                    const claimResult = await this.client.claimQuest(questId);
                    
                    if (claimResult.success) {
                        const reward = claimResult.rewards?.localCoins || 0;
                        this.localCoins = claimResult.newBalance?.localCoins || this.localCoins + reward;
                        log(this.name, 'success', `🎯 ${questId} +${reward} SLY`);
                        completedCount++;
                        
                        if (questId.includes('telegram') || questId.includes('twitter')) {
                            this.socialQuestsDone = true;
                        }
                    } else {
                        skippedCount++;
                    }
                } else {
                    skippedCount++;
                }
            } catch (e) {
                // Silently skip already-completed or unavailable quests
                const status = e.response?.status;
                if (status === 404) {
                    // Quest doesn't exist - skip silently
                } else {
                    skippedCount++;
                }
            }
        }
        
        if (completedCount > 0) {
            this.dailyQuestsDone = true;
            this.socialQuestsDone = true;
        }
        
        // If all quests were skipped (already done), mark as completed
        if (skippedCount > 0 && completedCount === 0) {
            log(this.name, 'info', '✅ All quests done');
            this.dailyQuestsDone = true;
            this.socialQuestsDone = true;
        }
        
        return completedCount;
    }

    async runCycle() {
        if (this.isRunning) return;
        this.isRunning = true;
        
        try {
            console.log('');
            log(this.name, 'info', '━'.repeat(45));
            log(this.name, 'info', '🔄 Starting cycle...');
            
            await this.client.warmupSession();
            await this.initialize();
            await this.runFaucet();
            await this.runQuests();
            
            // Calculate next run time based on faucet cooldown
            const faucetWait = this.faucetNextClaim > Date.now() ? this.faucetNextClaim : Date.now() + CONFIG.timing.faucetCooldown;
            this.nextRunTime = Math.max(faucetWait, Date.now() + CONFIG.timing.loopInterval);
            
            log(this.name, 'success', `✨ Cycle done! Next: ${formatTime(this.nextRunTime - Date.now())}`);
            
        } catch (e) {
            this.lastError = e.message;
            this.nextRunTime = Date.now() + CONFIG.timing.loopInterval;
            log(this.name, 'info', `⏳ Will retry in ${formatTime(CONFIG.timing.loopInterval)}`);
        } finally {
            this.isRunning = false;
        }
    }

    getPointsDiff() {
        return this.localCoins - this.initialCoins;
    }

    getStatus() {
        return {
            name: this.name,
            points: this.localCoins,
            diff: this.getPointsDiff(),
            daily: this.dailyQuestsDone ? '✅' : '❌',
            social: this.socialQuestsDone ? '✅' : '❌',
            onchain: this.onChainDone ? '✅' : 'N/A',
            nextRun: formatTime(Math.max(0, this.nextRunTime - Date.now())),
            tokenExp: this.tokenExpiry ? formatTime(this.tokenExpiry - Date.now()) : 'N/A'
        };
    }
}

// ==================== SCHEDULER ====================
class IndividualScheduler {
    constructor() {
        this.accounts = [];
    }

    async initialize() {
        loadAccounts();
        loadTokens();
        loadFingerprints();

        if (ACCOUNTS.length === 0) {
            console.log(chalk.red('[ERROR] No accounts found in accounts.json'));
            console.log(chalk.yellow('Please create accounts.json with your wallet private keys'));
            process.exit(1);
        }

        console.log(chalk.cyan(`[INFO] Loading ${ACCOUNTS.length} account(s)...`));
        
        for (const account of ACCOUNTS) {
            const state = new AccountState(account);
            this.accounts.push(state);
        }
    }

    printSummaryTable() {
        const table = new Table({
            head: ['Account', 'Points', 'Diff', 'Daily', 'Social', 'OnChain', 'Next Run', 'Token Exp'],
            style: { head: ['cyan'], border: ['grey'] }
        });

        for (const account of this.accounts) {
            const status = account.getStatus();
            const diffStr = status.diff >= 0 ? chalk.green(`+${status.diff}`) : chalk.red(status.diff);
            table.push([
                status.name,
                status.points,
                diffStr,
                status.daily,
                status.social,
                status.onchain,
                status.nextRun,
                status.tokenExp
            ]);
        }

        console.log('\n' + chalk.bold.cyan('╔' + '═'.repeat(78) + '╗'));
        console.log(chalk.bold.cyan('║' + ' '.repeat(25) + 'SIPAL AIRDROP - SolSlay' + ' '.repeat(29) + '║'));
        console.log(chalk.bold.cyan('╠' + '═'.repeat(78) + '╣'));
        console.log(table.toString());
        console.log(chalk.bold.cyan('╚' + '═'.repeat(78) + '╝'));
        console.log('');
    }

    async runScheduler() {
        console.log(chalk.cyan('[SCHEDULER] Starting bot...\n'));
        
        for (const account of this.accounts) {
            await account.initialize();
            await randomRequestDelay();
        }

        const initialPromises = this.accounts.map(async (account, index) => {
            await sleep(index * 5000);
            await account.runCycle();
        });
        
        await Promise.all(initialPromises);
        this.printSummaryTable();

        const scheduleAccount = async (account) => {
            while (true) {
                const waitTime = Math.max(0, account.nextRunTime - Date.now());
                if (waitTime > 0) {
                    await sleep(waitTime);
                }
                await account.runCycle();
                this.printSummaryTable();
            }
        };

        this.scheduleDailyReset();
        
        const schedulerPromises = this.accounts.map(account => scheduleAccount(account));
        await Promise.all(schedulerPromises);
    }

    scheduleDailyReset() {
        const now = new Date();
        const tomorrow = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
        const timeUntilReset = tomorrow.getTime() - now.getTime();

        setTimeout(() => {
            console.log(chalk.yellow('\n[RESET] Daily reset triggered!'));
            for (const account of this.accounts) {
                account.dailyQuestsDone = false;
                account.socialQuestsDone = false;
                account.nextRunTime = Date.now();
            }
            this.scheduleDailyReset();
        }, timeUntilReset);

        console.log(chalk.cyan(`[SCHEDULER] Daily reset scheduled in ${formatTime(timeUntilReset)}`));
    }
}

// ==================== MAIN ====================
async function main() {
    console.log(chalk.cyan('[INFO] Initializing SolSlay Bot...'));
    console.log('');
    
    const scheduler = new IndividualScheduler();
    await scheduler.initialize();
    await scheduler.runScheduler();
}

process.on('SIGINT', () => {
    console.log(chalk.yellow('\n[INFO] Shutting down gracefully...'));
    saveTokens();
    saveFingerprints();
    process.exit(0);
});

process.on('uncaughtException', (e) => {
    console.log(chalk.red(`[FATAL] Uncaught exception: ${e.message}`));
    saveTokens();
    saveFingerprints();
    process.exit(1);
});

main().catch(e => {
    console.log(chalk.red(`[FATAL] ${e.message}`));
    process.exit(1);
});
